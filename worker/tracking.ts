import { activityStatuses, during, elapsed, expenseCategories, pieceKey, riyadhDay, type Label, type Timer, type Tracker, type TrackingRecord } from '../src/tracking'
import type { Goal } from '../src/model'
import { ApiError, fields, readJson, requireInput, string, validId, type Env } from './types'

const int = (value: unknown, min: number, max: number) => {
  requireInput(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max)
  return value
}
function key(value: unknown) {
  const result = string(value, 36)
  requireInput(/^[a-zA-Z0-9_-]+$/.test(result))
  return result
}
function distinct<T extends { id: string }>(array: T[]) {
  requireInput(new Set(array.map(value => value.id)).size === array.length)
  return array
}
function textLabel(value: unknown): Label {
  if (typeof value === 'string') {
    const title = string(value, 120)
    requireInput(title)
    return title
  }
  const input = fields(value)
  const en = string(input.en, 120)
  const ar = string(input.ar, 120)
  requireInput(en && ar)
  return { en, ar }
}
export function trackingDate(value: unknown, optional = false) {
  const text = string(value, 10)
  if (optional && !text) return text
  const number = Date.parse(text + 'T00:00:00Z')
  requireInput(/^\d{4}-\d{2}-\d{2}$/.test(text) && Number.isFinite(number) && new Date(number).toISOString().startsWith(text))
  return text
}
export function trackingConfig(body: Record<string, unknown>): Pick<Goal, 'tracker' | 'period' | 'titleAr' | 'categoryAr' | 'descriptionAr' | 'salaryMinor'> {
  const raw = body.tracker == null ? undefined : fields(body.tracker)
  let tracker: Tracker | undefined
  if (raw?.kind === 'two-stage') {
    tracker = { kind: 'two-stage', target: int(raw.target, 1, 10000), first: textLabel(raw.first), last: textLabel(raw.last),
      firstWeight: int(raw.firstWeight, 1, 99), finance: raw.finance === true }
  } else if (raw?.kind === 'weekly') {
    requireInput(body.parent)
    tracker = { kind: 'weekly', target: int(raw.target, 1, 10000) }
  } else if (raw?.kind === 'items') {
    requireInput(Array.isArray(raw.groups) && raw.groups.length >= 1 && raw.groups.length <= 100)
    const groups = distinct(raw.groups.map(value => {
      const group = fields(value)
      requireInput(Array.isArray(group.rows) && group.rows.length <= 20 && (group.historical === true ? group.rows.length === 0 : group.rows.length > 0))
      const rows = distinct(group.rows.map(value => {
        const row = fields(value)
        return { id: key(row.id), label: row.label == null ? undefined : textLabel(row.label), count: int(row.count, 1, 100) }
      }))
      return { id: key(group.id), label: textLabel(group.label), historical: group.historical === true, rows }
    }))
    requireInput(groups.reduce((sum, group) => sum + group.rows.reduce((total, row) => total + row.count, 0), 0) <= 1000)
    let stages: Extract<Tracker, { kind: 'items' }>['stages']
    if (raw.stages != null) {
      requireInput(Array.isArray(raw.stages) && raw.stages.length > 0 && raw.stages.length <= 30)
      stages = distinct(raw.stages.map(value => {
        const stage = fields(value)
        return { id: key(stage.id), label: textLabel(stage.label), weight: int(stage.weight, 1, 1000), items: stage.items === true }
      }))
      requireInput(stages.filter(stage => stage.items).length === 1)
    }
    tracker = { kind: 'items', groups, stages }
  } else requireInput(!raw)
  let period: Goal['period']
  if (body.period != null) {
    const value = fields(body.period)
    const from = trackingDate(value.from)
    const to = trackingDate(value.to)
    requireInput(from <= to)
    period = { from, to }
  }
  return { tracker, period, titleAr: string(body.titleAr ?? '', 160), descriptionAr: string(body.descriptionAr ?? '', 2000),
    categoryAr: string(body.categoryAr ?? '', 64), salaryMinor: body.salaryMinor == null ? undefined : int(body.salaryMinor, 1, 1e12) }
}
export type RecordRow = { goal_id: string; id: string; data: string }
export const decodeTimer = (r: { id: string; goal_id: string; order_id: string; started: number; running: number | null; elapsed: number; revision: number }): Timer => ({
  id: r.id, goal: r.goal_id, order: r.order_id, started: r.started, running: r.running, elapsed: r.elapsed, revision: r.revision,
})
type TimerRow = Parameters<typeof decodeTimer>[0]
const note = (value: unknown) => string(value ?? '', 2000)
const short = (value: unknown) => string(value ?? '', 160)
function link(value: unknown) {
  const result = string(value ?? '', 1000)
  requireInput(!result || /^https?:\/\//i.test(result) && URL.canParse(result))
  return result
}
function attachment(value: unknown) {
  requireInput(value === '' || value === undefined || validId(value))
  return value ?? ''
}
function verifyPiece(config: Extract<Tracker, { kind: 'items' }>, id: string) {
  const [group, row, part] = id.split(':')
  const groupRow = config.groups.find(value => value.id === group && !value.historical)?.rows.find(value => value.id === row)
  const number = Number(part)
  requireInput(groupRow && Number.isInteger(number) && number > 0 && number <= groupRow.count && id === pieceKey(group, row, number))
}

export async function saveTracking(request: Request, env: Env, owner: string, goal: Goal, id: string, parentCompleted: boolean) {
  const config = goal.tracker
  requireInput(config && id.length <= 110)
  const previous = await env.DB.prepare('SELECT data FROM tracking_records WHERE owner=? AND goal_id=? AND id=?')
    .bind(owner, goal.id, id).first<{ data: string }>()
  const existing = previous ? JSON.parse(previous.data) as TrackingRecord : undefined
  if (request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM tracking_records WHERE owner=? AND goal_id=? AND id=?').bind(owner, goal.id, id).run()
    return
  }
  if (request.method !== 'PUT') throw new ApiError(405, 'method_not_allowed')
  const b = fields(await readJson(request, 8192))
  requireInput(!existing || existing.kind === b.kind)
  let record: TrackingRecord
  if (b.kind === 'order' && config.kind === 'two-stage') {
    const title = short(b.title)
    const agreed = trackingDate(b.agreed)
    const delivered = trackingDate(b.delivered ?? '', true)
    requireInput(validId(id) && title && (!delivered || delivered >= agreed))
    record = { kind: 'order', id, title, client: short(b.client), artwork: short(b.artwork), agreed, delivered,
      minor: b.minor == null ? null : int(b.minor, 0, 1e12), link: link(b.link), notes: note(b.notes), attachment: attachment(b.attachment) }
  } else if (b.kind === 'activity' && config.kind === 'weekly') {
    const title = short(b.title)
    const company = short(b.company)
    const day = trackingDate(b.day)
    const status = activityStatuses.find(status => status === b.status)
    requireInput(validId(id) && title && company && status && during(day, goal.period))
    if (!existing && (parentCompleted || goal.period && riyadhDay() > goal.period.to)) throw new ApiError(409, 'recurrence_stopped')
    record = { kind: 'activity', id, title, company, day, status, link: link(b.link), notes: note(b.notes) }
  } else if (b.kind === 'piece' && config.kind === 'items') {
    verifyPiece(config, id)
    requireInput(typeof b.done === 'boolean')
    record = { kind: 'piece', id, done: b.done, timestamp: b.done ? (existing?.kind === 'piece' && existing.done ? existing.timestamp : new Date().toISOString()) : '',
      title: short(b.title), color: short(b.color), notes: note(b.notes), attachment: attachment(b.attachment) }
  } else if (b.kind === 'stage' && config.kind === 'items') {
    const stage = config.stages?.find(stage => stage.id === id)
    requireInput(stage)
    record = { kind: 'stage', id, percent: stage.items ? 0 : int(b.percent, 0, 100), day: trackingDate(b.day ?? '', true), notes: note(b.notes), attachment: attachment(b.attachment) }
  } else if ((b.kind === 'expense' || b.kind === 'session') && config.kind === 'two-stage' && config.finance) {
    requireInput(validId(id) && validId(b.parent) && (!existing || 'parent' in existing && existing.parent === b.parent))
    const parent = await env.DB.prepare("SELECT 1 FROM tracking_records WHERE owner=? AND goal_id=? AND id=? AND kind='order'")
      .bind(owner, goal.id, b.parent).first()
    requireInput(parent)
    const day = trackingDate(b.day)
    if (b.kind === 'expense') {
      const title = short(b.title)
      const category = string(b.category ?? '', 40)
      requireInput(title && (!category || expenseCategories.some(item => item === category)))
      record = { kind: 'expense', id, parent: b.parent, title, category, minor: int(b.minor, 0, 1e12), day, notes: note(b.notes) }
    } else {
      const prior = existing?.kind === 'session' ? existing : undefined
      record = { kind: 'session', id, parent: b.parent, seconds: int(b.seconds, 1, 31_536_000), day, notes: note(b.notes),
        started: prior?.started ?? null, ended: prior?.ended ?? null, source: prior?.source ?? 'manual' }
    }
  } else throw new ApiError(400, 'invalid_tracking_record')

  const parent = 'parent' in record ? record.parent : null
  const file = 'attachment' in record ? record.attachment || null : null
  const updated = await env.DB.prepare(`INSERT INTO tracking_records(owner,goal_id,id,kind,parent,attachment,data)
    SELECT ?,?,?,?,?,?,? WHERE ? IS NULL OR EXISTS(SELECT 1 FROM attachments WHERE owner=? AND id=? AND retiring=0)
    ON CONFLICT(owner,goal_id,id) DO UPDATE SET attachment=excluded.attachment,data=excluded.data
    WHERE tracking_records.kind=excluded.kind AND tracking_records.parent IS excluded.parent`)
    .bind(owner, goal.id, id, record.kind, parent, file, JSON.stringify(record), file, owner, file).run()
  if (!updated.meta.changes) throw new ApiError(409, 'tracking_conflict')
}

export async function changeTimer(request: Request, env: Env, owner: string) {
  const b = fields(await readJson(request, 2048))
  const now = Date.now()
  if (b.action === 'start') {
    requireInput(validId(b.goal) && validId(b.order))
    const changed = await env.DB.prepare(`INSERT INTO active_timers(owner,goal_id,order_id,id,started,running,elapsed,revision)
      SELECT r.owner,r.goal_id,r.id,?,?,?,0,0 FROM tracking_records r JOIN goals g ON g.owner=r.owner AND g.id=r.goal_id
      WHERE r.owner=? AND r.goal_id=? AND r.id=? AND r.kind='order' AND json_extract(g.fields,'$.tracker.finance')=1
      ON CONFLICT(owner) DO NOTHING`).bind(crypto.randomUUID(), now, now, owner, b.goal, b.order).run()
    if (!changed.meta.changes) throw new ApiError(409, 'timer_conflict')
    return
  }
  const row = await env.DB.prepare('SELECT * FROM active_timers WHERE owner=?').bind(owner).first<TimerRow>()
  if (!row || row.id !== b.id || row.revision !== b.revision) throw new ApiError(409, 'timer_conflict')
  if (b.action === 'stop') {
    const record: TrackingRecord = { kind: 'session', id: row.id, parent: row.order_id, source: 'timer',
      seconds: Math.max(1, Math.floor(elapsed(decodeTimer(row), now) / 1000)), day: riyadhDay(row.started), started: row.started, ended: now, notes: '' }
    const [saved] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO tracking_records(owner,goal_id,id,kind,parent,data)
        SELECT owner,goal_id,id,'session',order_id,? FROM active_timers WHERE owner=? AND id=? AND revision=?`)
        .bind(JSON.stringify(record), owner, row.id, row.revision),
      env.DB.prepare('DELETE FROM active_timers WHERE owner=? AND id=? AND revision=?').bind(owner, row.id, row.revision),
    ])
    if (!saved.meta.changes) throw new ApiError(409, 'timer_conflict')
    return
  }
  requireInput((b.action === 'pause' && row.running !== null) || (b.action === 'resume' && row.running === null))
  const changed = await env.DB.prepare('UPDATE active_timers SET running=?,elapsed=?,revision=revision+1 WHERE owner=? AND id=? AND revision=?')
    .bind(b.action === 'pause' ? null : now, elapsed(decodeTimer(row), now), owner, row.id, row.revision).run()
  if (!changed.meta.changes) throw new ApiError(409, 'timer_conflict')
}
