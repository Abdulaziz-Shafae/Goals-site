import { expect, it } from 'vitest'
import { canComplete, goalDefaults, progress } from '../src/model'
import { annualFinancials, elapsed, itemProgress, orderFinancials, pieceKey, riyadhDay, twoStage, weekOf, weekly, type Tracker, type TrackingRecord } from '../src/tracking'
const period = { from: '2027-01-01', to: '2027-12-31' }
const stages = { kind: 'two-stage', target: 7, first: 'Agreed', last: 'Delivered', firstWeight: 50, finance: true } as const
const order = (id: string, delivered = '', agreed = '2027-01-03', minor: number | null = 10000): Extract<TrackingRecord, { kind: 'order' }> =>
  ({ kind: 'order', id, title: id, client: 'One client', artwork: '', agreed, delivered, minor, link: '', notes: '', attachment: '' })
const piece = (id: string, done = true): TrackingRecord => ({ kind: 'piece', id, done, title: '', color: '', notes: '', timestamp: '', attachment: '' })

it('counts unique agreements and deliveries with independent clients, weights and annual boundaries', () => {
  const records = [order('a', '2027-02-01'), order('b', '2027-02-01'), order('c'), order('d'), order('prior', '2027-02-01', '2026-12-12')]
  const result = twoStage(stages, records, period)
  expect(result.orders.length).toBe(4)
  expect(result.completed.length).toBe(2)
  expect(result.percent).toBeCloseTo(42.857)
  expect(twoStage({ ...stages, firstWeight: 25 }, records, period).value).toBe(2.5)
  const excess = Array.from({ length: 9 }, (_, i) => order(String(i), '2027-01-16'))
  expect(twoStage(stages, excess, period)).toMatchObject({ value: 9, percent: 100, remaining: 0 })
  expect(canComplete({ ...goalDefaults(), tracker: stages, period, records })).toBe(false)
})

it('preserves dated activities and groups partial weeks by the Riyadh boundary', () => {
  expect(riyadhDay(Date.parse('2027-01-02T21:00:00Z'))).toBe('2027-01-03')
  expect(weekOf('2027-01-02')).toBe('2026-12-27')
  expect(weekOf('2027-01-03')).toBe('2027-01-03')
  expect(weekOf('2027-01-03', 1)).toBe('2026-12-28')
  const records = ['2026-12-31', '2027-01-01', '2027-01-03', '2027-12-31', '2028-01-01'].map((day, i): TrackingRecord =>
    ({ kind: 'activity', id: String(i), title: 'Role', company: 'Company', day, status: 'interview', link: '', notes: '' }))
  expect(weekly(records, period, 0, '2026-12-31').count).toBe(0)
  expect(weekly(records, period, 0, '2027-01-03')).toMatchObject({ count: 1, total: 3, weeks: [{ week: '2027-01-03', count: 1 }, { week: '2026-12-27', count: 1 }] })
  expect(weekly(records, period, 0, '2028-01-05').total).toBe(3)
})

it('tracks 42 independent pieces, fractional historical baseline and weighted stages', () => {
  const config: Extract<Tracker, { kind: 'items' }> = {
    kind: 'items', groups: [
      ...Array.from({ length: 7 }, (_, i) => ({ id: 'completed-' + i, label: 'Historical', historical: true, rows: [] })),
      ...[2, 10, 9].map((count, i) => ({ id: 'remaining-' + i, label: 'Group', rows: [{ id: 'one', count }, { id: 'two', count }] })),
    ],
    stages: Array.from({ length: 8 }, (_, i) => ({ id: 'stage-' + i, label: 'Stage', weight: 1, items: i === 0 })),
  }
  expect(itemProgress(config, [])).toMatchObject({ total: 42, pieces: 0, sections: 7, printing: 70, overall: 8.75, complete: false })
  const key = (number: number) => pieceKey('remaining-1', 'one', number)
  const selected = itemProgress(config, [piece(key(10)), piece(key(4)), piece(key(10))])
  expect(selected.groups[8].rows.map(row => row.done)).toEqual([2, 0])
  expect(selected.printing).toBeCloseTo(71)
  expect(itemProgress(config, [piece(key(10), false), piece(key(4))]).pieces).toBe(1)
  const complete = config.groups.flatMap(group => group.rows.flatMap(row => Array.from({ length: row.count }, (_, i) => piece(pieceKey(group.id, row.id, i + 1)))))
  expect(itemProgress(config, complete)).toMatchObject({ sections: 10, printing: 100, overall: 12.5, complete: false })
  const other = config.stages!.slice(1).map((stage): TrackingRecord => ({ kind: 'stage', id: stage.id, percent: 100, day: '', notes: '', attachment: '' }))
  expect(itemProgress(config, [...complete, ...other]).complete).toBe(true)
  expect(itemProgress({ kind: 'items', groups: [{ id: 'wallets', label: 'Widgets', rows: [{ id: 'row', count: 5 }] }] }, [piece('wallets:row:5')]).pieces).toBe(1)
})

it('calculates costs in halalas and weighted hourly profit across applicable orders', () => {
  const expense = (id: string, minor: number, category: string): TrackingRecord => ({ kind: 'expense', id, minor, category, parent: 'a', title: id, day: '2027-01-05', notes: '' })
  const session = (parent: string, seconds: number): TrackingRecord => ({ kind: 'session', id: parent, parent, seconds, day: '2027-01-05', started: null, ended: null, source: 'manual', notes: '' })
  const records = [expense('paper', 3000, 'Materials'), expense('shipping', 2000, 'Delivery'), session('a', 3600), session('b', 10800)]
  expect(orderFinancials(order('a'), records)).toMatchObject({ materials: 3000, costs: 5000, profit: 5000, margin: 50, hourly: 5000 })
  expect(orderFinancials(order('a', '', '2027-01-03', 4000), records).profit).toBe(-1000)
  expect(orderFinancials(order('a', '', '2027-01-03', null), records).profit).toBeNull()
  expect(orderFinancials(order('c'), records).hourly).toBeNull()
  expect(annualFinancials([order('a'), order('b')], records)).toMatchObject({ costs: 5000, profit: 15000, seconds: 14400, hourly: 3750 })
  expect(orderFinancials(order('a'), [expense('paper', 4000, 'Materials')]).costs).toBe(4000)
})

it('calculates timer duration from persisted timestamps without paused time', () => {
  const active = { id: 'x', order: 'o', goal: 'g', started: 1000, running: 1000, elapsed: 0, revision: 0 }
  expect(elapsed(active, 4000)).toBe(3000)
  expect(elapsed({ ...active, running: null, elapsed: 3000 }, 18000)).toBe(3000)
  expect(elapsed({ ...active, running: 18000, elapsed: 3000 }, 20000)).toBe(5000)
  expect(progress({ ...goalDefaults(), method: 'financial', target: 40000, period }).percent).toBe(0)
})
