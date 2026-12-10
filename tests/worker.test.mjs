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
    env = { DB, FILES, APP_ORIGIN: origin, PROXY_SECRET: proxy, OWNER_PASSWORD_HASH: verifier(password) }
    const signedIn = await call('login', 'POST', { password })
    expect(signedIn.status).toBe(200)
    const header = signedIn.headers.get('Set-Cookie')
    expect(header).toMatch(/^__Host-goals_owner=[a-f0-9]{64}; Max-Age=3888000; Path=\/; Secure; HttpOnly; SameSite=Strict$/)
    session = header.split(';')[0]
  })
  afterAll(async () => { await simulator?.dispose() })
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
})
