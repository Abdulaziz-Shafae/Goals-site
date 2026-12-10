import { canComplete, defaultPreferences, moneyMinor, progress, statusChange, today, type Board, type Entry, type Goal, type Preferences } from '../src/model'
import { isBuiltInCover } from '../src/covers'
import { identity, login, logout, matchesSecret, rate } from './auth'
import { ApiError, fields, json, readBytes, readJson, requireInput, string, validId, type Env } from './types'
import { validateEntry, validateGoal, validatePreferences } from './validation'
import { changeTimer, decodeTimer, saveTracking, type RecordRow } from './tracking'

type GoalRow = { id: string; fields: string; sort_order: number }
type EntryRow = { id: string; goal_id: string; fields: string; amount_minor: number | null; value_minor: number | null; created: string; updated: string }
const decodeGoal = (row: GoalRow): Goal => ({ ...JSON.parse(row.fields), id: row.id, order: row.sort_order, entries: [] })
const decodeEntry = (row: EntryRow): Entry => ({
  ...JSON.parse(row.fields), id: row.id,
  ...(row.value_minor === null ? {} : { value: row.value_minor / 100 }),
  amount: row.amount_minor === null ? null : row.amount_minor / 100, created: row.created, updated: row.updated,
})
async function board(env: Env, owner: string): Promise<Board> {
  const [goals, entries, preferences, records, timers] = await env.DB.batch([
    env.DB.prepare('SELECT id,fields,sort_order FROM goals WHERE owner=?').bind(owner),
    env.DB.prepare('SELECT id,goal_id,fields,amount_minor,value_minor,created,updated FROM progress_entries WHERE owner=?').bind(owner),
    env.DB.prepare('SELECT fields FROM user_preferences WHERE owner=?').bind(owner),
    env.DB.prepare('SELECT goal_id,id,data FROM tracking_records WHERE owner=? ORDER BY rowid').bind(owner),
    env.DB.prepare('SELECT * FROM active_timers WHERE owner=?').bind(owner),
  ])
  const mapped = new Map((goals.results as GoalRow[]).map(row => [row.id, decodeGoal(row)]))
  for (const row of entries.results as EntryRow[]) mapped.get(row.goal_id)?.entries.push(decodeEntry(row))
  for (const row of records.results as RecordRow[]) {
    const goal = mapped.get(row.goal_id)
    if (goal) (goal.records ??= []).push(JSON.parse(row.data))
  }
  const prefs = (preferences.results[0] as { fields?: string } | undefined)?.fields
  return {
    goals: [...mapped.values()],
    preferences: typeof prefs === 'string' ? JSON.parse(prefs) as Preferences : defaultPreferences,
    capabilities: { ai: Boolean(env.AI), files: Boolean(env.FILES) },
    timer: timers.results[0] ? decodeTimer(timers.results[0] as Parameters<typeof decodeTimer>[0]) : null,
  }
}
async function getGoal(env: Env, owner: string, id: string) {
  const row = await env.DB.prepare('SELECT id,fields,sort_order FROM goals WHERE owner=? AND id=?').bind(owner, id).first<GoalRow>()
  return row ? decodeGoal(row) : null
}
async function checkFile(env: Env, owner: string, id: string, cover: boolean) {
  if (!id) return
  const item = await env.DB.prepare('SELECT mime FROM attachments WHERE owner=? AND id=? AND retiring=0').bind(owner, id).first<{ mime: string }>()
  requireInput(item && (!cover || item.mime.startsWith('image/')))
}
const isFileType = (mime: string, bytes: Uint8Array) => {
  const at = (...prefix: number[]) => prefix.every((byte, index) => bytes[index] === byte)
  switch (mime) {
    case 'image/png': return at(137, 80, 78, 71, 13, 10, 26, 10)
    case 'image/jpeg': return at(255, 216, 255)
    case 'image/webp': return at(82, 73, 70, 70) && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80
    case 'application/pdf': return at(37, 80, 68, 70, 45)
    default: return false
  }
}

async function fileRoute(request: Request, env: Env, owner: string, id?: string) {
  if (!env.FILES) throw new ApiError(503, 'files_unavailable')
  if (!id && request.method === 'POST') {
    await rate(env, owner + ':files', 60 * 60 * 1000, 15)
    const mime = request.headers.get('Content-Type') ?? ''
    const bytes = await readBytes(request, 5 * 1024 * 1024)
    if (!isFileType(mime, bytes)) throw new ApiError(415, 'unsupported_type')
    const file = crypto.randomUUID()
    const key = owner + '/' + file
    await env.FILES.put(key, bytes)
    try { await env.DB.prepare('INSERT INTO attachments (owner,id,mime,size,created) VALUES (?,?,?,?,?)').bind(owner, file, mime, bytes.byteLength, Date.now()).run() }
    catch (error) { await env.FILES.delete(key); throw error }
    return json({ id: file }, 201)
  }
  if (!validId(id) || request.method !== 'GET') throw new ApiError(404, 'not_found')
  const item = await env.DB.prepare('SELECT mime,size FROM attachments WHERE owner=? AND id=? AND retiring=0').bind(owner, id).first<{ mime: string; size: number }>()
  if (!item) throw new ApiError(404, 'not_found')
  const object = await env.FILES.get(owner + '/' + id)
  if (!object) throw new ApiError(404, 'not_found')
  return new Response(object.body as unknown as ReadableStream, { headers: {
    'Content-Type': item.mime, 'Content-Length': String(item.size), 'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
    'Content-Disposition': item.mime === 'application/pdf' ? 'attachment; filename="attachment.pdf"' : 'inline',
  } })
}

async function goalRoute(request: Request, env: Env, owner: string, id: string, resource?: string, entryId?: string) {
  const current = await getGoal(env, owner, id)
  const method = request.method
  if (!resource && method === 'PUT') {
    const goal = validateGoal(await readJson(request))
    if (current) requireInput(goal.parent === current.parent)
    if (goal.status === 'completed' && current?.status !== 'completed' && (goal.tracker || goal.method === 'financial' && goal.period)) {
      const live = current ? (await board(env, owner)).goals.find(item => item.id === id) : undefined
      if (!canComplete({ ...goal, id, entries: live?.entries ?? [], records: live?.records })) throw new ApiError(409, 'target_not_met')
    }
    if (goal.parent) {
      const parent = await getGoal(env, owner, goal.parent)
      requireInput(parent && !parent.parent && goal.parent !== id)
    }
    const privateCover = isBuiltInCover(goal.cover) ? '' : goal.cover
    await checkFile(env, owner, privateCover, true)
    const transition = statusChange({ ...goal, id, entries: [], status: current?.status ?? 'active',
      completed: current?.completed ?? '', completionHistory: current?.completionHistory, completionReset: current?.completionReset }, goal.status)
    goal.completed = transition.completed
    goal.completionHistory = transition.completionHistory
    goal.completionReset = transition.completionReset
    const { parent, order, ...values } = goal
    const changed = await env.DB.prepare(`INSERT INTO goals (owner,id,parent,sort_order,fields)
      SELECT ?,?,?,?,? WHERE ?='' OR EXISTS (SELECT 1 FROM attachments WHERE owner=? AND id=? AND retiring=0)
      ON CONFLICT(owner,id) DO UPDATE SET fields=excluded.fields,updated=CURRENT_TIMESTAMP
      WHERE goals.parent IS excluded.parent`).bind(owner, id, parent, order, JSON.stringify({ ...values, parent }), privateCover, owner, privateCover).run()
    if (!changed.meta.changes) throw new ApiError(409, 'goal_conflict')
    return json(await board(env, owner), current ? 200 : 201)
  }
  if (!current) throw new ApiError(404, 'not_found')
  if (resource === 'tracking' && entryId) {
    const parent = current.parent ? await getGoal(env, owner, current.parent) : null
    await saveTracking(request, env, owner, current, entryId, parent?.status === 'completed')
    return json(await board(env, owner))
  }
  if (!resource && method === 'GET') return json((await board(env, owner)).goals.find(goal => goal.id === id))
  if (!resource && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM goals WHERE owner=? AND id=?').bind(owner, id).run()
    return json(await board(env, owner))
  }
  if (resource !== 'entries') throw new ApiError(404, 'not_found')
  if (method === 'GET' && !entryId) return json((await board(env, owner)).goals.find(goal => goal.id === id)?.entries ?? [])
  if (!validId(entryId)) throw new ApiError(404, 'not_found')
  if (method === 'DELETE') {
    await env.DB.prepare('DELETE FROM progress_entries WHERE owner=? AND goal_id=? AND id=?').bind(owner, id, entryId).run()
  } else if (method === 'PUT') {
    const record = await env.DB.prepare('SELECT fields FROM progress_entries WHERE owner=? AND goal_id=? AND id=?').bind(owner, id, entryId).first<{ fields: string }>()
    const entryMethod = record ? (JSON.parse(record.fields) as Entry).method : current.method
    const entry = validateEntry(await readJson(request), entryMethod)
    await checkFile(env, owner, entry.attachment, false)
    const { value, amount, ...values } = entry
    const stored = JSON.stringify({ ...values, ...(entry.method === 'financial' ? {} : { value }) })
    const changed = await env.DB.prepare(`INSERT INTO progress_entries (owner,goal_id,id,fields,value_minor,amount_minor,created,updated)
      SELECT ?,?,?,?,?,?,?,? WHERE ?='' OR EXISTS (SELECT 1 FROM attachments WHERE owner=? AND id=? AND retiring=0)
      ON CONFLICT(owner,goal_id,id) DO UPDATE SET fields=excluded.fields,
      value_minor=excluded.value_minor,amount_minor=excluded.amount_minor,updated=excluded.updated
      WHERE json_extract(progress_entries.fields,'$.method')=json_extract(excluded.fields,'$.method')`)
      .bind(owner, id, entryId, stored, entry.method === 'financial' ? moneyMinor(value) : null,
        amount === null ? null : moneyMinor(amount), new Date().toISOString(), new Date().toISOString(),
        entry.attachment, owner, entry.attachment).run()
    if (!changed.meta.changes) throw new ApiError(409, 'entry_conflict')
  } else throw new ApiError(405, 'method_not_allowed')
  return json(await board(env, owner))
}

async function aiRoute(request: Request, env: Env, owner: string) {
  if (!env.AI) throw new ApiError(503, 'ai_unavailable')
  const current = await board(env, owner)
  if (!current.preferences.ai) throw new ApiError(403, 'ai_disabled')
  const body = fields(await readJson(request))
  const language = body.lang === 'ar' ? 'Arabic' : 'English'
  let content: string
  let task: string
  if (body.goal) {
    const goal = current.goals.find(item => item.id === body.goal)
    if (!goal) throw new ApiError(404, 'not_found')
    const { value, target } = progress(goal, current.goals)
    content = JSON.stringify({ title: goal.title, method: goal.method, value, target, due: goal.due, today: today(), unit: goal.unit })
    task = 'Suggest concise next steps or milestones for the goal.'
  } else {
    content = string(body.prompt, 800)
    requireInput(content)
    task = 'Extract proposed goal titles from the request.'
  }
  await rate(env, owner + ':ai', 24 * 60 * 60 * 1000, 5)
  const result = await env.AI.run('@cf/zai-org/glm-4.7-flash', {
    messages: [{ role: 'system', content: task + ' Return only a JSON array of one to five plain strings, each at most 160 characters, in ' + language + '.' },
      { role: 'user', content }],
    max_tokens: 400,
  })
  const output: unknown = 'response' in result ? result.response
    : 'choices' in result && Array.isArray(result.choices) ? result.choices[0]?.message?.content : undefined
  try {
    const items: unknown = typeof output === 'string' ? JSON.parse(output) : output
    if (Array.isArray(items) && items.length > 0 && items.length <= 5 && items.every(item => typeof item === 'string' && item.trim() && item.length <= 160)) return json(items)
  } catch { /* Use the same response for malformed model output. */ }
  throw new ApiError(502, 'invalid_ai_output')
}

async function importGoals(request: Request, env: Env, owner: string) {
  const input = await readJson(request)
  requireInput(Array.isArray(input) && input.length > 0 && input.length <= 30)
  const ordered = input.map(value => {
    const raw = fields(value)
    requireInput(validId(raw.id))
    const goal = validateGoal(raw)
    requireInput(goal.status === 'active' && !goal.cover)
    return { ...goal, id: raw.id }
  }).sort((a, b) => Number(Boolean(a.parent)) - Number(Boolean(b.parent)))
  requireInput(new Set(ordered.map(goal => goal.id)).size === ordered.length)
  const existing = (await board(env, owner)).goals
  const ids = new Map<string, string>()
  const statements = ordered.flatMap(goal => {
    const parent = goal.parent ? ids.get(goal.parent) : null
    requireInput(parent !== undefined && (!goal.parent || ordered.some(item => item.id === goal.parent && !item.parent)))
    const match = existing.find(item => item.id === goal.id || item.parent === parent && (
      item.title.trim().toLowerCase() === goal.title.toLowerCase() ||
      Boolean(goal.titleAr && (item.titleAr === goal.titleAr || item.title === goal.titleAr))))
    ids.set(goal.id, match?.id ?? goal.id)
    if (match) return []
    const { id, order, ...values } = goal
    return [env.DB.prepare(`INSERT INTO goals(owner,id,parent,sort_order,fields)
      SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM goals WHERE owner=? AND parent IS ? AND
        (lower(trim(json_extract(fields,'$.title')))=lower(?) OR
          (?<>'' AND (json_extract(fields,'$.titleAr')=? OR json_extract(fields,'$.title')=?))))
      ON CONFLICT(owner,id) DO NOTHING`)
      .bind(owner, id, parent, order, JSON.stringify({ ...values, parent }), owner, parent, goal.title, goal.titleAr ?? '', goal.titleAr ?? '', goal.titleAr ?? '')]
  })
  if (statements.length) await env.DB.batch(statements)
  return json(await board(env, owner))
}

async function handle(request: Request, env: Env) {
  const url = new URL(request.url)
  if (url.origin !== env.APP_ORIGIN || !(await matchesSecret(env.PROXY_SECRET, request.headers.get('X-Goals-Proxy') ?? ''))) throw new ApiError(403, 'forbidden')
  const method = request.method
  if (method !== 'GET' && request.headers.get('Origin') !== env.APP_ORIGIN) throw new ApiError(403, 'invalid_origin')
  if (method === 'POST' && url.pathname === '/api/login') return login(request, env)
  const who = await identity(request, env)
  const owner = who.id
  if (method !== 'GET') await rate(env, owner + ':write', 60 * 1000, 45)
  const [, api, resource, id, child, item, extra] = url.pathname.split('/')
  if (api !== 'api' || extra !== undefined) throw new ApiError(404, 'not_found')
  if (resource === 'logout' && !id && method === 'POST') return logout(env, who.sessionHash)
  if (resource === 'goal-import' && !id && method === 'POST') return importGoals(request, env, owner)
  if ((resource === 'board' || resource === 'goals') && !id && method === 'GET') return json(await board(env, owner))
  if (resource === 'goals' && validId(id)) return goalRoute(request, env, owner, id, child, item)
  if (resource === 'files' && !child) return fileRoute(request, env, owner, id)
  if (resource === 'ai' && !id && method === 'POST') return aiRoute(request, env, owner)
  if (resource === 'timer' && !id && method === 'POST') {
    await changeTimer(request, env, owner)
    return json(await board(env, owner))
  }
  if (resource === 'preferences' && !id && method === 'PUT') {
    const preferences = validatePreferences(await readJson(request))
    await env.DB.prepare('INSERT INTO user_preferences VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET fields=excluded.fields')
      .bind(owner, JSON.stringify(preferences)).run()
    return json(await board(env, owner))
  }
  if (resource === 'order' && !id && method === 'PUT') {
    const ids = await readJson(request)
    requireInput(Array.isArray(ids) && ids.length <= 500 && ids.every(validId) && new Set(ids).size === ids.length)
    const root = (await board(env, owner)).goals.filter(goal => !goal.parent)
    const available = new Set(root.map(goal => goal.id))
    requireInput(ids.length === root.length && ids.every(id => available.has(id)))
    if (ids.length) await env.DB.batch(ids.map((id, index) =>
      env.DB.prepare('UPDATE goals SET sort_order=? WHERE owner=? AND id=? AND parent IS NULL').bind(index, owner, id)))
    return json(await board(env, owner))
  }
  throw new ApiError(404, 'not_found')
}

export async function cleanExpired(env: Env, now = Date.now()) {
  const cutoff = now - 24 * 60 * 60 * 1000
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires<=?').bind(now),
    env.DB.prepare('DELETE FROM rate_limits WHERE bucket<?').bind(cutoff),
  ])
  if (!env.FILES) return
  const objects = await env.DB.prepare(`UPDATE attachments SET retiring=1 WHERE rowid IN (
    SELECT a.rowid FROM attachments a WHERE a.created<? AND
      NOT EXISTS (SELECT 1 FROM goals g WHERE g.owner=a.owner AND json_extract(g.fields,'$.cover')=a.id) AND
      NOT EXISTS (SELECT 1 FROM progress_entries p WHERE p.owner=a.owner AND json_extract(p.fields,'$.attachment')=a.id) AND
      NOT EXISTS (SELECT 1 FROM tracking_records r WHERE r.owner=a.owner AND r.attachment=a.id)
      ORDER BY a.retiring DESC, a.created LIMIT 100
  ) RETURNING owner,id`).bind(cutoff).all<{ owner: string; id: string }>()
  if (!objects.results.length) return
  await env.FILES.delete(objects.results.map(file => file.owner + '/' + file.id))
  await env.DB.batch(objects.results.map(file =>
    env.DB.prepare('DELETE FROM attachments WHERE owner=? AND id=? AND retiring=1').bind(file.owner, file.id)))
}

export default {
  async scheduled(_event: unknown, env: Env) { await cleanExpired(env) },
  async fetch(request: Request, env: Env) {
    try { return await handle(request, env) }
    catch (error) {
      if (error instanceof ApiError) return json({ error: error.code }, error.status)
      console.error(JSON.stringify({ event: 'request_failed', method: request.method }))
      return json({ error: 'internal_error' }, 500)
    }
  },
}
