import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { Miniflare } from 'miniflare'
import worker, { cleanExpired } from '../worker/index'
import { goalDefaults, progress, today } from '../src/model'

const password = randomBytes(24).toString('base64url')
const verifier = (value) => {
  const salt = randomBytes(16)
  return 'pbkdf2-sha256$100000$' + salt.toString('hex') + '$' + pbkdf2Sync(value, salt, 100000, 32, 'sha256').toString('hex')
}
const origin = 'https://test.example'
const proxy = 'test-proxy-secret'
let simulator
let env
let parent
let child
let session = ''
const legacyId = crypto.randomUUID()
const call = (path, method = 'GET', body, headers = {}) => worker.fetch(new Request(origin + '/api/' + path, {
  method,
  headers: { 'X-Goals-Proxy': proxy, Origin: origin, Cookie: session,
    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
  body: body instanceof Uint8Array ? body : body === undefined ? undefined : JSON.stringify(body),
}), env)
const entry = { title: 'Contract', value: 1, amount: 820.05, date: today(), notes: '', description: '', attachment: '', link: '' }

describe.sequential('Worker and D1', () => {
  beforeAll(async () => {
    simulator = new Miniflare({
      workers: [{ config: {
        name: 'goals-test', compatibilityDate: '2026-12-07',
        manifest: { mainModule: 'index.js', modules: {
          'index.js': { type: 'esm', contents: 'export default { fetch() { return new Response(null) } }' },
        } },
        env: { DB: { type: 'd1', name: 'test-db' }, FILES: { type: 'r2', name: 'test-files' } },
      } }],
    })
    const DB = await simulator.getD1Database('DB')
    const FILES = await simulator.getR2Bucket('FILES')
    const sql = await readFile(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8')
    for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) await DB.prepare(statement).run()
    await DB.prepare('INSERT INTO users VALUES (?,?,?)').bind('owner','legacy@example.test','Owner').run()
    await DB.prepare('INSERT INTO goals(owner,id,sort_order,fields) VALUES (?,?,0,?)')
      .bind('owner', legacyId, JSON.stringify({ ...goalDefaults(), title: 'Existing goal' })).run()
    const migration = await readFile(new URL('../migrations/0002_owner_password.sql', import.meta.url), 'utf8')
    for (const statement of migration.split(';').map(part => part.trim()).filter(Boolean)) await DB.prepare(statement).run()
    const tracking = await readFile(new URL('../migrations/0003_goal_tracking.sql', import.meta.url), 'utf8')
    for (const statement of tracking.split(';').map(part => part.trim()).filter(Boolean)) await DB.prepare(statement).run()
    env = { DB, FILES, APP_ORIGIN: origin, PROXY_SECRET: proxy, OWNER_PASSWORD_HASH: verifier(password) }
    const signedIn = await call('login', 'POST', { password })
    expect(signedIn.status).toBe(200)
    const header = signedIn.headers.get('Set-Cookie')
    expect(header).toMatch(/^__Host-goals_owner=[a-f0-9]{64}; Max-Age=3888000; Path=\/; Secure; HttpOnly; SameSite=Strict$/)
    session = header.split(';')[0]
  })
  afterAll(async () => { await simulator?.dispose() })
  it('updates an allowlisted cover without changing progress or needing file storage', async () => {
    const goal = { ...goalDefaults(), title: 'Illustrated savings', method: 'financial', target: 4000, start: 350 }
    const fileStorage = env.FILES
    delete env.FILES
    try {
      const path = 'goals/' + goal.id
      expect((await call(path, 'PUT', { ...goal, cover: 'builtin:unknown' })).status).toBe(400)
      const created = await call(path, 'PUT', { ...goal, cover: 'builtin:vehicle' })
      expect(created.status).toBe(201)
      const saved = (await created.json()).goals.find(item => item.id === goal.id)
      expect(saved.cover).toBe('builtin:vehicle')
      expect(progress(saved, []).percent).toBe(8.75)
      const updated = await call(path, 'PUT', { ...saved, cover: '' })
      expect(updated.status).toBe(200)
      const removed = (await updated.json()).goals.find(item => item.id === goal.id)
      expect(removed.cover).toBe('')
      expect(progress(removed, []).percent).toBe(8.75)
    } finally {
      env.FILES = fileStorage
      await call('goals/' + goal.id, 'DELETE')
    }
  })
  it('requires proxy authorization, a valid session, and same-origin mutations', async () => {
    expect((await call('board', 'GET', undefined, { 'X-Goals-Proxy': '' })).status).toBe(403)
    expect((await call('board', 'GET', undefined, { Cookie: '' })).status).toBe(401)
    expect((await call('preferences', 'PUT', {}, { Origin: 'https://wrong.example' })).status).toBe(403)
    expect((await call('login', 'POST', { password }, { Origin: 'https://wrong.example' })).status).toBe(403)
    const existing = await call('goals/' + legacyId)
    expect((await existing.json()).title).toBe('Existing goal')
    await call('goals/' + legacyId, 'DELETE')
  })
  it('throttles guessing while a separate authorized device can still unlock', async () => {
    const address = { Cookie: '', 'CF-Connecting-IP': '192.0.2.3' }
    for (let index = 0; index < 5; index++) expect((await call('login', 'POST', { password: 'incorrect' }, address)).status).toBe(401)
    expect((await call('login', 'POST', { password }, address)).status).toBe(429)
    const accepted = await call('login', 'POST', { password }, { Cookie: '', 'CF-Connecting-IP': '192.0.2.4' })
    expect(accepted.status).toBe(200)
    const second = accepted.headers.get('Set-Cookie').split(';')[0]
    expect(second).not.toBe(session)
    expect((await call('board', 'GET', undefined, { Cookie: second })).status).toBe(200)
    expect((await call('logout', 'POST', undefined, { Cookie: second })).status).toBe(200)
    expect((await call('board', 'GET', undefined, { Cookie: second })).status).toBe(401)
    expect((await call('board')).status).toBe(200)
  })
  it('invalidates remembered devices when the password is rotated', async () => {
    const prior = env.OWNER_PASSWORD_HASH
    env.OWNER_PASSWORD_HASH = verifier('a different password')
    try { expect((await call('board')).status).toBe(401) }
    finally { env.OWNER_PASSWORD_HASH = prior }
  })
  it('validates, creates, and retrieves goals and one level of sub-goals', async () => {
    parent = { ...goalDefaults(), title: 'Contracts', target: 5, method: 'count' }
    expect((await call('goals/' + parent.id, 'PUT', { ...parent, title: '' })).status).toBe(400)
    expect((await call('goals/' + parent.id, 'PUT', parent)).status).toBe(201)
    child = { ...goalDefaults(), title: 'Find a lead', parent: parent.id }
    expect((await call('goals/' + child.id, 'PUT', child)).status).toBe(201)
    const nested = { ...goalDefaults(), title: 'Too deep', parent: child.id }
    expect((await call('goals/' + nested.id, 'PUT', nested)).status).toBe(400)
    expect((await (await call('goals/' + child.id)).json()).parent).toBe(parent.id)
  })
  it('upserts progress by stable id and recalculates after edit and deletion', async () => {
    const path = `goals/${parent.id}/entries/${crypto.randomUUID()}`
    expect((await call(path, 'PUT', { ...entry, value: 2.3 })).status).toBe(400)
    expect((await call(path, 'PUT', entry)).status).toBe(200)
    const repeated = await (await call(path, 'PUT', entry)).json()
    expect(repeated.goals.find(goal => goal.id === parent.id).entries).toHaveLength(1)
    const result = await (await call(path, 'PUT', { ...entry, value: 3 })).json()
    expect(progress(result.goals.find(goal => goal.id === parent.id)).percent).toBe(60)
    const remaining = await (await call(path, 'DELETE')).json()
    expect(progress(remaining.goals.find(goal => goal.id === parent.id)).percent).toBe(0)
  })
  it('persists preferences and root order, then cascades goal deletion', async () => {
    const other = { ...goalDefaults(), title: 'Other' }
    await call('goals/' + other.id, 'PUT', other)
    expect((await call('order', 'PUT', [other.id, parent.id])).status).toBe(200)
    const preferences = { lang: 'ar', theme: 'light', ai: false }
    expect((await call('preferences', 'PUT', preferences)).status).toBe(200)
    const stored = await (await call('board')).json()
    expect(stored.preferences).toEqual(preferences)
    expect(stored.goals.find(goal => goal.id === other.id).order).toBe(0)
    expect((await call('goals/' + parent.id, 'DELETE')).status).toBe(200)
    expect((await call('goals/' + child.id)).status).toBe(404)
  })
  it('rejects cross-owner access and unauthenticated file requests', async () => {
    const foreignId = crypto.randomUUID()
    await env.DB.prepare('INSERT INTO users(id) VALUES (?)').bind('other').run()
    await env.DB.prepare('INSERT INTO goals(owner,id,sort_order,fields) VALUES (?,?,0,?)').bind('other', foreignId, '{}').run()
    expect((await call('goals/' + foreignId)).status).toBe(404)
    expect((await call('files/' + foreignId, 'GET', undefined, { Cookie: '' })).status).toBe(401)
    expect((await call('files/' + foreignId)).status).toBe(404)
    const bytes = new TextEncoder().encode('%PDF-1.7 sample')
    expect((await call('files', 'POST', bytes, { 'Content-Type': 'image/png' })).status).toBe(415)
    const uploaded = await call('files', 'POST', bytes, { 'Content-Type': 'application/pdf' })
    expect(uploaded.status).toBe(201)
    const { id } = await uploaded.json()
    const downloaded = await call('files/' + id)
    expect(downloaded.headers.get('Content-Disposition')).toMatch(/^attachment/)
    expect(new Uint8Array(await downloaded.arrayBuffer())).toEqual(bytes)
    const unsigned = await call('files/' + id, 'GET', undefined, { Cookie: '' })
    expect(unsigned.status).toBe(401)
    await cleanExpired(env, Date.now() + 25 * 60 * 60 * 1000)
    expect(await env.FILES.get('owner/' + id)).toBeNull()
  })
  it('imports repeatably, retains existing goals, and completes the timer once across concurrent devices', async () => {
    await env.DB.prepare("DELETE FROM rate_limits WHERE subject='owner:write'").run()
    const expenseGoal = { ...goalDefaults(), title: 'Tracking example', tracker: { kind: 'two-stage', target: 2, first: 'Agreed', last: 'Delivered', firstWeight: 50, finance: true } }
    const recurring = { ...goalDefaults(), parent: expenseGoal.id, title: 'Activity example', tracker: { kind: 'weekly', target: 10 } }
    const payload = [expenseGoal, recurring]
    expect((await call('goal-import', 'POST', payload, { Cookie: '' })).status).toBe(401)
    const first = await call('goal-import', 'POST', payload)
    expect(first.status).toBe(200)
    const second = await (await call('goal-import', 'POST', [{ ...expenseGoal, description: 'Do not overwrite' }, recurring])).json()
    expect(second.goals.filter(goal => goal.id === expenseGoal.id)).toHaveLength(1)
    expect(second.goals.find(goal => goal.id === expenseGoal.id).description).toBe('')
    expect(second.goals.find(goal => goal.id === recurring.id).parent).toBe(expenseGoal.id)
    const record = { kind: 'order', title: 'One agreement', agreed: today(), minor: 42000 }
    const id = crypto.randomUUID()
    const other = crypto.randomUUID()
    const path = 'goals/' + expenseGoal.id + '/tracking/'
    expect((await call(path + id, 'PUT', record)).status).toBe(200)
    expect((await call(path + other, 'PUT', record)).status).toBe(200)
    const start = await call('timer', 'POST', { action: 'start', goal: expenseGoal.id, order: id })
    expect(start.status).toBe(200)
    const running = (await start.json()).timer
    expect((await call('timer', 'POST', { action: 'start', goal: expenseGoal.id, order: other })).status).toBe(409)
    const paused = await (await call('timer', 'POST', { action: 'pause', id: running.id, revision: running.revision })).json()
    expect(paused.timer.running).toBeNull()
    expect((await (await call('board')).json()).timer).toEqual(paused.timer)
    const resumed = await (await call('timer', 'POST', { action: 'resume', id: running.id, revision: paused.timer.revision })).json()
    expect(resumed.timer.running).not.toBeNull()
    const stop = { action: 'stop', id: running.id, revision: resumed.timer.revision }
    const attempts = await Promise.all([call('timer', 'POST', stop), call('timer', 'POST', stop)])
    expect(attempts.map(result => result.status).sort()).toEqual([200, 409])
    const stored = await (await call('board')).json()
    const sessions = stored.goals.find(goal => goal.id === expenseGoal.id).records.filter(item => item.kind === 'session')
    expect(sessions).toHaveLength(1)
    expect(stored.timer).toBeNull()
    const session = sessions[0]
    expect((await call(path + session.id, 'PUT', { ...session, seconds: 3600 })).status).toBe(200)
    expect((await call(path + session.id, 'DELETE')).status).toBe(200)
    const application = { kind: 'activity', company: 'Company', title: 'Role', status: 'applied', day: today() }
    const appPath = 'goals/' + recurring.id + '/tracking/' + crypto.randomUUID()
    expect((await call(appPath, 'PUT', application)).status).toBe(200)
    const changed = await (await call(appPath, 'PUT', { ...application, status: 'interview' })).json()
    expect(changed.goals.find(goal => goal.id === recurring.id).records).toHaveLength(1)
    expect((await call('goals/' + expenseGoal.id, 'PUT', { ...expenseGoal, status: 'completed' })).status).toBe(409)
    for (const key of [id, other]) expect((await call(path + key, 'PUT', { ...record, delivered: today() })).status).toBe(200)
    expect((await call('goals/' + expenseGoal.id, 'PUT', { ...expenseGoal, status: 'completed' })).status).toBe(200)
    expect((await call('goals/' + recurring.id + '/tracking/' + crypto.randomUUID(), 'PUT', application)).status).toBe(409)
  })
  it('edits and deletes deposits, expenses, manual sessions and numbered selections', async () => {
    await env.DB.prepare("DELETE FROM rate_limits WHERE subject='owner:write'").run()
    const savings = { ...goalDefaults(), title: 'Savings example', method: 'financial', target: 1000 }
    const numbered = { ...goalDefaults(), title: 'Numbered example', tracker: { kind: 'items',
      groups: [{ id: 'group', label: 'Group', rows: [{ id: 'original', count: 10 }, { id: 'second', count: 2 }] }] } }
    expect((await call('goal-import', 'POST', [savings, numbered])).status).toBe(200)
    const savingsPath = 'goals/' + savings.id + '/entries/'
    const deposit = savingsPath + crypto.randomUUID()
    const withdrawal = savingsPath + crypto.randomUUID()
    expect((await call(deposit, 'PUT', { ...entry, value: 340.25, amount: null })).status).toBe(200)
    expect((await call(withdrawal, 'PUT', { ...entry, value: -100.25, amount: null })).status).toBe(200)
    const balance = async () => progress((await (await call('goals/' + savings.id)).json()))
    expect(await balance()).toEqual({ value: 240, target: 1000, percent: 24 })
    expect((await call(deposit, 'PUT', { ...entry, value: 440.25, amount: null })).status).toBe(200)
    expect((await balance()).value).toBe(340)
    expect((await call(withdrawal, 'DELETE')).status).toBe(200)
    expect((await balance()).value).toBe(440.25)
    const path = 'goals/' + numbered.id + '/tracking/'
    expect((await call(path + 'group:original:11', 'PUT', { kind: 'piece', done: true })).status).toBe(400)
    expect((await call(path + 'group:original:10', 'PUT', { kind: 'piece', done: true })).status).toBe(200)
    expect((await call(path + 'group:original:4', 'PUT', { kind: 'piece', done: true })).status).toBe(200)
    expect((await call(path + 'group:original:4', 'PUT', { kind: 'piece', done: false })).status).toBe(200)
    const pieceGoal = (await (await call('goals/' + numbered.id)).json())
    expect(pieceGoal.records.filter(record => record.done).map(record => record.id)).toEqual(['group:original:10'])
    const orders = (await (await call('board')).json()).goals.find(goal => goal.tracker?.kind === 'two-stage')
    const parent = orders.records.find(record => record.kind === 'order').id
    const orderPath = 'goals/' + orders.id + '/tracking/'
    const expense = orderPath + crypto.randomUUID()
    const manual = orderPath + crypto.randomUUID()
    const cost = { kind: 'expense', parent, title: 'Example cost', minor: 780, category: 'Materials', day: today() }
    expect((await call(expense, 'PUT', cost)).status).toBe(200)
    expect((await call(expense, 'PUT', { ...cost, minor: 1200 })).status).toBe(200)
    expect((await call(manual, 'PUT', { kind: 'session', parent, seconds: 7264, day: today() })).status).toBe(200)
    const updated = (await (await call('goals/' + orders.id)).json())
    expect(updated.records.find(record => record.kind === 'expense').minor).toBe(1200)
    expect(updated.records.find(record => record.kind === 'session')).toMatchObject({ source: 'manual', seconds: 7264 })
    expect((await call(expense, 'DELETE')).status).toBe(200)
    expect((await call(manual, 'DELETE')).status).toBe(200)
  })
})
