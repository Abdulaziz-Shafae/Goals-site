export type Label = string | { en: string; ar: string }
export type Period = { from: string; to: string }
export type ItemGroup = { id: string; label: Label; historical?: boolean; rows: { id: string; label?: Label; count: number }[] }
export type Tracker =
  | { kind: 'two-stage'; target: number; first: Label; last: Label; firstWeight: number; finance: boolean }
  | { kind: 'weekly'; target: number }
  | { kind: 'items'; groups: ItemGroup[]; stages?: { id: string; label: Label; weight: number; items?: boolean }[] }
export type TrackingRecord =
  | { kind: 'order'; id: string; title: string; client: string; artwork: string; agreed: string; delivered: string; minor: number | null; link: string; notes: string; attachment: string }
  | { kind: 'activity'; id: string; title: string; company: string; day: string; status: 'applied' | 'interview' | 'offer' | 'rejected'; link: string; notes: string }
  | { kind: 'piece'; id: string; done: boolean; timestamp: string; title: string; color: string; notes: string; attachment: string }
  | { kind: 'stage'; id: string; percent: number; day: string; notes: string; attachment: string }
  | { kind: 'expense'; id: string; parent: string; title: string; category: string; minor: number; day: string; notes: string }
  | { kind: 'session'; id: string; parent: string; seconds: number; day: string; started: number | null; ended: number | null; source: 'manual' | 'timer'; notes: string }
export type Timer = { id: string; goal: string; order: string; started: number; running: number | null; elapsed: number; revision: number }
export const activityStatuses = ['applied', 'interview', 'offer', 'rejected'] as const
export const expenseCategories = ['Materials', 'Paint', 'Surface', 'Drawing object', 'Packaging', 'Delivery', 'Other', 'Total cost'] as const
export const label = (value: Label, lang: 'en' | 'ar') => typeof value === 'string' ? value : value[lang]
export const during = (day: string, period?: Period) => Boolean(day && (!period || day >= period.from && day <= period.to))
export const pieceKey = (group: string, row: string, number: number) => group + ':' + row + ':' + number
export const riyadhDay = (time = Date.now()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(time)
const dayMs = 86_400_000
const dayValue = (day: string) => Date.parse(day + 'T00:00:00Z')
const dayString = (time: number) => new Date(time).toISOString().slice(0, 10)
export function weekOf(day: string, start = 0) {
  const time = dayValue(day)
  const offset = (new Date(time).getUTCDay() - start + 7) % 7
  return dayString(time - offset * dayMs)
}
export function weekly(records: TrackingRecord[], period: Period | undefined, start: number, day: string) {
  const activities = records.filter((record): record is Extract<TrackingRecord, { kind: 'activity' }> =>
    record.kind === 'activity' && during(record.day, period))
  const history = new Map<string, number>()
  for (const record of activities) {
    const week = weekOf(record.day, start)
    history.set(week, (history.get(week) ?? 0) + 1)
  }
  const reference = period ? [period.from, day, period.to].sort()[1] : day
  const current = weekOf(reference, start)
  const first = period ? weekOf(period.from, start) : [...history.keys(), current].sort()[0]
  const weeks = []
  for (let time = dayValue(current); time >= dayValue(first) && weeks.length < 530; time -= 7 * dayMs) {
    const week = dayString(time)
    weeks.push({ week, count: history.get(week) ?? 0 })
  }
  return { current, count: day < (period?.from ?? '') ? 0 : history.get(current) ?? 0, total: activities.length, weeks }
}
export function twoStage(config: Extract<Tracker, { kind: 'two-stage' }>, records: TrackingRecord[], period?: Period) {
  const orders = records.filter((r): r is Extract<TrackingRecord, { kind: 'order' }> => r.kind === 'order' && during(r.agreed, period))
  const completed = orders.filter(r => during(r.delivered, period))
  const value = orders.length * config.firstWeight / 100 + completed.length * (1 - config.firstWeight / 100)
  return { orders, completed, value, percent: Math.min(100, value / config.target * 100), remaining: Math.max(0, config.target - completed.length) }
}
export function itemProgress(config: Extract<Tracker, { kind: 'items' }>, records: TrackingRecord[]) {
  const done = new Set(records.flatMap(record => record.kind === 'piece' && record.done ? [record.id] : []))
  const groups = config.groups.map(group => {
    const rows = group.rows.map(row => ({
      ...row, done: Array.from({ length: row.count }, (_, index) => pieceKey(group.id, row.id, index + 1)).filter(key => done.has(key)).length,
    }))
    const size = rows.reduce((sum, row) => sum + row.count, 0)
    const count = rows.reduce((sum, row) => sum + row.done, 0)
    return { ...group, rows, size, done: count, fraction: group.historical ? 1 : size ? count / size : 0 }
  })
  const sections = groups.filter(group => group.fraction === 1).length
  const total = groups.reduce((sum, group) => sum + group.size, 0)
  const pieces = groups.reduce((sum, group) => sum + group.done, 0)
  const printing = groups.length ? groups.reduce((sum, group) => sum + group.fraction, 0) / groups.length * 100 : 0
  const stages = config.stages?.map(stage => {
    const record = records.find(r => r.kind === 'stage' && r.id === stage.id)
    const percent = stage.items ? printing : record?.kind === 'stage' ? record.percent : 0
    return { ...stage, percent }
  }) ?? []
  const weight = stages.reduce((sum, stage) => sum + stage.weight, 0)
  const overall = weight ? stages.reduce((sum, stage) => sum + stage.percent * stage.weight, 0) / weight : total ? pieces / total * 100 : printing
  return { groups, sections, total, pieces, printing, stages, overall, complete: stages.length ? stages.every(stage => stage.percent === 100) : groups.length > 0 && sections === groups.length }
}
export const elapsed = (timer: Timer, now = Date.now()) => timer.elapsed + (timer.running === null ? 0 : Math.max(0, now - timer.running))
export const durationLabel = (seconds: number) => [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':')
export function orderFinancials(order: Extract<TrackingRecord, { kind: 'order' }>, records: TrackingRecord[]) {
  const expenses = records.filter((r): r is Extract<TrackingRecord, { kind: 'expense' }> => r.kind === 'expense' && r.parent === order.id)
  const sessions = records.filter((r): r is Extract<TrackingRecord, { kind: 'session' }> => r.kind === 'session' && r.parent === order.id)
  const costs = expenses.reduce((sum, r) => sum + r.minor, 0)
  const materials = expenses.filter(r => ['Materials', 'Paint', 'Surface', 'Drawing object'].includes(r.category)).reduce((sum, r) => sum + r.minor, 0)
  const seconds = sessions.reduce((sum, r) => sum + r.seconds, 0)
  const profit = order.minor === null ? null : order.minor - costs
  return { expenses, sessions, costs, materials, seconds, profit, margin: profit === null || !order.minor ? null : profit / order.minor * 100,
    hourly: profit === null || !seconds ? null : profit * 3600 / seconds }
}
export function annualFinancials(orders: Extract<TrackingRecord, { kind: 'order' }>[], records: TrackingRecord[]) {
  const summaries = orders.map(order => orderFinancials(order, records))
  const known = summaries.filter(summary => summary.profit !== null)
  const timed = known.filter(summary => summary.seconds > 0)
  const registered = orders.filter(order => order.minor !== null)
  const execution = summaries.filter(summary => summary.seconds > 0)
  const seconds = summaries.reduce((sum, r) => sum + r.seconds, 0)
  const profit = known.length ? known.reduce((sum, r) => sum + (r.profit ?? 0), 0) : null
  return { value: registered.length ? registered.reduce((sum, order) => sum + (order.minor ?? 0), 0) : null,
    costs: summaries.reduce((sum, r) => sum + r.costs, 0), seconds, profit,
    averageSeconds: execution.length ? seconds / execution.length : null, averageProfit: profit === null ? null : profit / known.length,
    hourly: timed.length ? timed.reduce((sum, r) => sum + (r.profit ?? 0), 0) * 3600 / timed.reduce((sum, r) => sum + r.seconds, 0) : null }
}
