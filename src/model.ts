import { during, itemProgress, twoStage, weekly, type Period, type Timer, type Tracker, type TrackingRecord } from './tracking'

export const methods = ['completion', 'count', 'financial', 'percentage', 'custom', 'milestones'] as const
export const statuses = ['active', 'completed', 'paused', 'cancelled'] as const
export type Method = typeof methods[number]
export type Status = typeof statuses[number]
export type Entry = {
  id: string
  method: Method
  title: string
  value: number
  amount: number | null
  date: string
  description: string
  notes: string
  link: string
  attachment: string
  created: string
  updated: string
}
export type Goal = {
  id: string
  parent: string | null
  title: string
  description: string
  motivation: string
  category: string
  cover: string
  due: string
  method: Method
  target: number | null
  start: number
  unit: string
  strategy: 'sum' | 'latest'
  priority: 'normal' | 'high'
  status: Status
  completed: string
  completionHistory?: string[]
  completionReset?: string
  size: 'auto' | 'compact' | 'wide'
  pinned: boolean
  order: number
  entries: Entry[]
  period?: Period
  titleAr?: string
  descriptionAr?: string
  categoryAr?: string
  salaryMinor?: number
  tracker?: Tracker
  records?: TrackingRecord[]
}
export type Preferences = { lang: 'en' | 'ar'; theme: 'dark' | 'light' | 'system'; ai: boolean; weekStart?: number }
export type Board = { goals: Goal[]; preferences: Preferences; capabilities?: { ai: boolean; files: boolean }; timer?: Timer | null }
export const defaultPreferences: Preferences = { lang: 'en', theme: 'dark', ai: false }
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format()
export const goalDefaults = (): Goal => ({
  id: crypto.randomUUID(), title: '', parent: null, description: '', motivation: '', category: '',
  cover: '', due: '', method: 'completion', target: null, start: 0, unit: '', strategy: 'sum',
  priority: 'normal', status: 'active', completed: '', size: 'auto', pinned: false, order: Date.now(), entries: [],
})

export function moneyMinor(value: number) {
  return Math.round((Math.abs(value) + Number.EPSILON) * 100) * Math.sign(value)
}

export function progress(goal: Goal, children: Goal[] = []) {
  const records = goal.records ?? []
  if (goal.tracker?.kind === 'two-stage') {
    const result = twoStage(goal.tracker, records, goal.period)
    return { value: result.value, target: goal.tracker.target, percent: result.percent }
  }
  if (goal.tracker?.kind === 'items') {
    const result = itemProgress(goal.tracker, records)
    return { value: result.overall, target: 100, percent: result.overall }
  }
  if (goal.tracker?.kind === 'weekly') {
    const result = weekly(records, goal.period, 0, today())
    return { value: result.count, target: goal.tracker.target, percent: Math.min(100, result.count / goal.tracker.target * 100) }
  }
  const history = goal.entries.filter(entry => entry.method === goal.method && (!goal.period || during(entry.date, goal.period)))
  const latest = history.reduce<Entry | undefined>((result, entry) =>
    !result || `${entry.date}${entry.created}` > `${result.date}${result.created}` ? entry : result, undefined)
  let target = goal.target && goal.target > 0 && Number.isFinite(goal.target) ? goal.target : null
  let value = goal.start + history.reduce((sum, entry) => sum + entry.value, 0)
  switch (goal.method) {
    case 'completion':
      target = 1
      value = goal.status === 'completed' ||
        history.some(entry => entry.value === 1 && entry.created > (goal.completionReset ?? '')) ? 1 : 0
      break
    case 'percentage':
      target = 100
      value = latest?.value ?? goal.start
      break
    case 'financial':
      value = (moneyMinor(goal.start) + history.reduce((sum, entry) => sum + moneyMinor(entry.value), 0)) / 100
      break
    case 'custom':
      if (goal.strategy === 'latest') value = latest?.value ?? goal.start
      break
    case 'milestones': {
      const included = children.filter(child => child.parent === goal.id && child.status !== 'cancelled')
      target = included.length || null
      value = included.filter(child => child.status === 'completed').length
      break
    }
  }
  return { value, target, percent: target === null ? null : Math.min(100, Math.max(0, value / target * 100)) }
}

export function canComplete(goal: Goal) {
  const records = goal.records ?? []
  if (goal.tracker?.kind === 'two-stage') return twoStage(goal.tracker, records, goal.period).remaining === 0
  if (goal.tracker?.kind === 'items') return itemProgress(goal.tracker, records).complete
  if (goal.tracker?.kind === 'weekly') return false
  return goal.method !== 'financial' || !goal.period || (progress(goal).percent ?? 0) >= 100
}

export function statusChange(goal: Goal, status: Status): Goal {
  const completed = status === 'completed' ? goal.completed || today() : ''
  const history = goal.completionHistory ?? (goal.completed ? [goal.completed] : [])
  return {
    ...goal, status, completed,
    completionHistory: completed && !goal.completed ? [...history, completed] : history,
    completionReset: goal.status === 'completed' && status !== 'completed' ? new Date().toISOString() : goal.completionReset,
  }
}

export function validValue(method: Method, value: number) {
  if (!Number.isFinite(value) || Math.abs(value) > 1e10) return false
  switch (method) {
    case 'completion': return value === 1
    case 'percentage': return value >= 0 && value <= 100
    case 'count': return Number.isInteger(value) && value !== 0
    case 'financial': return Math.abs(moneyMinor(value) / 100 - value) < 1e-8 && value !== 0
    case 'custom': return true
    case 'milestones': return false
  }
}
