import { describe, expect, it } from 'vitest'
import { goalDefaults, progress, statusChange, validValue, type Entry, type Goal, type Method } from '../src/model'

const entry = (method: Method, value: number, date = '2026-11-02'): Entry => ({
  id: crypto.randomUUID(), method, title: '', value, amount: null, date, description: '', notes: '',
  link: '', attachment: '', created: date, updated: date,
})
const goal = (method: Method, details: Partial<Goal> = {}) => ({ ...goalDefaults(), method, ...details })

describe('progress', () => {
  it('supports binary completion and explicit status transitions', () => {
    const active = goal('completion')
    expect(progress(active).percent).toBe(0)
    expect(progress({ ...active, entries: [entry('completion', 1)] }).percent).toBe(100)
    const done = statusChange(active, 'completed')
    expect(done.completed).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(statusChange(done, 'completed').completed).toBe(done.completed)
    expect(statusChange(done, 'active').completed).toBe('')
    expect(statusChange(done, 'active').completionHistory).toEqual([done.completed])
    const reopened = statusChange({ ...done, entries: [entry('completion', 1)] }, 'active')
    expect(reopened.entries).toHaveLength(1)
    expect(progress(reopened).percent).toBe(0)
    expect(statusChange(active, 'paused').status).toBe('paused')
  })
  it('counts records and preserves values above the target', () => {
    const current = goal('count', { start: 1, target: 3, entries: [entry('count', 4), entry('financial', 7)] })
    expect(progress(current)).toEqual({ value: 5, target: 3, percent: 100 })
    expect(progress({ ...current, entries: [] }).value).toBe(1)
  })
  it('adds and subtracts money precisely and clamps negative bars', () => {
    const current = goal('financial', { start: .1, target: 1, entries: [entry('financial', .2), entry('financial', -.29)] })
    expect(progress(current).value).toBe(.01)
    expect(progress({ ...current, entries: [entry('financial', -5)] }).percent).toBe(0)
    expect(validValue('financial', 5.001)).toBe(false)
  })
  it('selects latest percentage by entry date and rejects out-of-range values', () => {
    const current = goal('percentage', { entries: [entry('percentage', 82, '2026-12-02'), entry('percentage', 97)] })
    expect(progress(current).percent).toBe(82)
    expect([0, 100].every(value => validValue('percentage', value))).toBe(true)
    expect([-1, 101, Infinity, NaN].some(value => validValue('percentage', value))).toBe(false)
  })
  it('supports cumulative and latest custom values without invalid targets', () => {
    const current = goal('custom', { target: 21.1, start: .5, entries: [entry('custom', 10.5), entry('custom', 4.25, '2026-12-02')] })
    expect(progress(current).value).toBe(15.25)
    expect(progress({ ...current, strategy: 'latest' }).value).toBe(4.25)
    for (const target of [0, -10, Infinity, NaN, null]) expect(progress({ ...current, target }).percent).toBeNull()
  })
  it('counts only included milestones and handles an empty milestone list', () => {
    const current = goal('milestones')
    const child = goal('completion', { parent: current.id })
    expect(progress(current).percent).toBeNull()
    expect(progress(current, [child, statusChange({ ...child, id: '2' }, 'completed'), statusChange({ ...child, id: '3' }, 'cancelled')]).percent).toBe(50)
    expect(progress({ ...current, method: 'count', target: 1 }, [child]).percent).toBe(0)
  })
})
