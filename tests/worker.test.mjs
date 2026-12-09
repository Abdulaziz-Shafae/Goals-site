import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { Miniflare } from 'miniflare'
import worker, { cleanExpired } from '../worker/index'
import { goalDefaults, progress, today } from '../src/model'

const token = randomBytes(32).toString('base64url')
const hash = createHash('sha256').update(token).digest('base64url')
const origin = 'https://test.example'
const proxy = 'test-proxy-secret'
let simulator
let env
let parent
let child
const call = (path, method = 'GET', body, headers = {}) => worker.fetch(new Request(origin + '/api/' + path, {
  method,
  headers: { 'X-Goals-Proxy': proxy, Origin: origin, Cookie: '__Host-goals_session=' + token,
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
    await DB.prepare('INSERT INTO users VALUES (?,?,?)').bind('owner','owner@example.test','Owner').run()
    await DB.prepare('INSERT INTO users VALUES (?,?,?)').bind('other','other@example.test','Other').run()
    await DB.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(hash,'owner',Date.now()+60000).run()
    env = { DB, FILES, APP_ORIGIN: origin, PROXY_SECRET: proxy,
      GOOGLE_CLIENT_ID: 'local-test', GOOGLE_CLIENT_SECRET: 'local-test', ALLOWED_GOOGLE_EMAIL: 'owner@example.test' }
  })
  afterAll(async () => { await simulator?.dispose() })
  it('requires proxy authorization, a valid session, and same-origin mutations', async () => {
    expect((await call('board', 'GET', undefined, { 'X-Goals-Proxy': '' })).status).toBe(403)
    expect((await call('board', 'GET', undefined, { Cookie: '' })).status).toBe(401)
    expect((await call('preferences', 'PUT', {}, { Origin: 'https://wrong.example' })).status).toBe(403)
    const authorization = await call('auth/google')
    expect(authorization.status).toBe(303)
    expect(authorization.headers.get('Set-Cookie')).toContain('Secure; HttpOnly; SameSite=Lax')
    expect(new URL(authorization.headers.get('Location')).searchParams.get('code_challenge_method')).toBe('S256')
    const rejected = await call('auth/callback?state=bad&code=untrusted')
    expect(rejected.headers.get('Location')).toBe(origin + '/login?signin=error')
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
  it('accepts only the verified owner returned by Google and revokes sessions on logout', async () => {
    const original = globalThis.fetch
    let verified = false
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (request, init) => {
      if (request === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'mock-access-token' })
      if (request === 'https://openidconnect.googleapis.com/v1/userinfo') {
        return Response.json({ sub: 'owner', email: 'owner@example.test', email_verified: verified, name: 'Owner' })
      }
      return original(request, init)
    })
    try {
      const callback = () => call('auth/callback?state=test-state&code=mock-code', 'GET', undefined, {
        Cookie: '__Host-goals_oauth=test-state.test-verifier',
      })
      expect((await callback()).headers.get('Location')).toBe(origin + '/login?signin=error')
      verified = true
      const accepted = await callback()
      expect(accepted.headers.get('Location')).toBe(origin + '/')
      const session = accepted.headers.getSetCookie().find(header => header.startsWith('__Host-goals_session='))?.split(';')[0]
      expect(session).toBeTruthy()
      expect((await call('board', 'GET', undefined, { Cookie: session })).status).toBe(200)
      expect((await call('logout', 'POST', undefined, { Cookie: session })).status).toBe(200)
      expect((await call('board', 'GET', undefined, { Cookie: session })).status).toBe(401)
    } finally { fetchMock.mockRestore() }
  })
})
