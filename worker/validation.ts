import { methods, statuses, validValue, type Entry, type Goal, type Method, type Preferences } from '../src/model'
import { fields, requireInput, string, validId } from './types'
import { trackingConfig } from './tracking'
import { isBuiltInCover } from '../src/covers'

function member<T extends string>(value: unknown, options: readonly T[]): T {
  requireInput(typeof value === 'string' && options.includes(value as T))
  return value as T
}
function date(value: unknown) {
  const result = string(value, 10)
  if (result) {
    const timestamp = Date.parse(result + 'T00:00:00Z')
    requireInput(/^\d{4}-\d{2}-\d{2}$/.test(result) && Number.isFinite(timestamp) && new Date(timestamp).toISOString().startsWith(result))
  }
  return result
}
function file(value: unknown) {
  requireInput(value === '' || validId(value))
  return value
}
export function validateGoal(input: unknown): Omit<Goal, 'id' | 'entries'> {
  const body = fields(input)
  const title = string(body.title, 160)
  const method = member(body.method, methods)
  const target = body.target
  const start = body.start
  const parent = body.parent
  const order = body.order
  requireInput(title && (parent === null || validId(parent)) && typeof order === 'number' && Number.isSafeInteger(order)
    && typeof body.pinned === 'boolean')
  requireInput(target === null || (['count', 'financial', 'custom'].includes(method) && typeof target === 'number' && target > 0 && validValue(method, target)))
  requireInput(typeof start === 'number' && (start === 0 || (method !== 'completion' && validValue(method, start))))
  return {
    ...trackingConfig(body),
    title, parent, order, method, target, start, pinned: body.pinned,
    description: string(body.description, 2000), motivation: string(body.motivation, 2000), category: string(body.category, 64),
    cover: isBuiltInCover(body.cover) ? body.cover : file(body.cover), due: date(body.due), unit: string(body.unit, 32), completed: '',
    size: member(body.size, ['auto', 'compact', 'wide']), status: member(body.status, statuses),
    strategy: member(body.strategy, ['sum', 'latest']), priority: member(body.priority, ['normal', 'high']),
  }
}
export function validateEntry(input: unknown, method: Method): Omit<Entry, 'id' | 'created' | 'updated'> {
  const body = fields(input)
  const value = body.value
  const amount = body.amount
  const day = date(body.date)
  const link = string(body.link, 1000)
  requireInput(day && typeof value === 'number' && validValue(method, value) &&
    (amount === null || (method === 'count' && typeof amount === 'number' && amount >= 0 && (amount === 0 || validValue('financial', amount)))))
  if (link) {
    requireInput(/^https?:\/\//i.test(link))
    requireInput(URL.canParse(link))
  }
  return { method, value, amount, date: day, link, title: string(body.title, 160), description: string(body.description, 2000),
    notes: string(body.notes, 2000), attachment: file(body.attachment) }
}
export function validatePreferences(input: unknown): Preferences {
  const body = fields(input)
  requireInput(typeof body.ai === 'boolean')
  const weekStart = body.weekStart
  requireInput(weekStart === undefined || typeof weekStart === 'number' && Number.isInteger(weekStart) && weekStart >= 0 && weekStart <= 6)
  return { lang: member(body.lang, ['en', 'ar']), theme: member(body.theme, ['dark', 'light', 'system']), ai: body.ai, weekStart }
}
