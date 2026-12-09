import { ApiError, SID, STATE, type Env } from './types'

const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN = 'https://oauth2.googleapis.com/token'
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo'
const secureCookie = (key: string, value: string, age: number) => `${key}=${value}; Max-Age=${age}; Path=/; Secure; HttpOnly; SameSite=Lax`
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)))
const hash = async (value: string) => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
export function cookie(request: Request, name: string) {
  return request.headers.get('Cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='))?.slice(name.length + 1) ?? ''
}
function redirect(location: string, cookies: string[] = []) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
  cookies.forEach(value => headers.append('Set-Cookie', value))
  return new Response(null, { status: 303, headers })
}
const configured = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.ALLOWED_GOOGLE_EMAIL)
const callback = (env: Env) => env.APP_ORIGIN + '/api/auth/callback'
export async function matchesSecret(expected: string, actual: string) {
  if (!expected || !actual) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(expected), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
  const message = new TextEncoder().encode(actual)
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(expected))
  return crypto.subtle.verify('HMAC', key, signature, message)
}
export async function startGoogle(env: Env) {
  if (!configured(env)) throw new ApiError(503, 'sign_in_unconfigured')
  const state = random()
  const verifier = random()
  const query = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: callback(env),
    response_type: 'code', scope: 'openid email profile', state, code_challenge: await hash(verifier),
    code_challenge_method: 'S256', prompt: 'select_account' })
  return redirect(GOOGLE + '?' + query, [secureCookie(STATE, state + '.' + verifier, 600)])
}
export async function finishGoogle(request: Request, env: Env, url: URL) {
  if (!configured(env)) throw new ApiError(503, 'sign_in_unconfigured')
  const [state, verifier] = cookie(request, STATE).split('.')
  const code = url.searchParams.get('code')
  const deny = () => redirect(env.APP_ORIGIN + '/login?signin=error', [secureCookie(STATE, '', 0)])
  if (!state || !verifier || !code || !(await matchesSecret(state, url.searchParams.get('state') ?? ''))) return deny()
  const exchange = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({
    code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: callback(env),
    code_verifier: verifier, grant_type: 'authorization_code',
  }), redirect: 'error' })
  if (!exchange.ok) return deny()
  const token = await exchange.json() as { access_token?: string }
  if (!token.access_token) return deny()
  const response = await fetch(USERINFO, { headers: { Authorization: 'Bearer ' + token.access_token }, redirect: 'error' })
  if (!response.ok) return deny()
  const profile = await response.json() as { sub?: string; email?: string; email_verified?: boolean; name?: string }
  const email = profile.email?.toLowerCase()
  if (!profile.sub || !email || profile.email_verified !== true || email !== env.ALLOWED_GOOGLE_EMAIL.trim().toLowerCase()
    || (env.ALLOWED_GOOGLE_SUB && profile.sub !== env.ALLOWED_GOOGLE_SUB)) return deny()
  const owner = profile.sub
  const session = random()
  const hashValue = await hash(session)
  const now = Date.now()
  const age = 60 * 60 * 24 * 14
  const prior = await hash(cookie(request, SID))
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,name) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,name=excluded.name')
      .bind(owner, email, profile.name?.slice(0, 120) ?? email),
    env.DB.prepare('DELETE FROM sessions WHERE expires <= ? OR token_hash = ?').bind(now, prior),
    env.DB.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(hashValue, owner, now + age * 1000),
  ])
  return redirect(env.APP_ORIGIN + '/', [secureCookie(STATE, '', 0), secureCookie(SID, session, age)])
}
export async function identity(request: Request, env: Env) {
  const token = cookie(request, SID)
  if (!/^[\w-]{43}$/.test(token) || !configured(env)) throw new ApiError(401, 'sign_in_required')
  const sessionHash = await hash(token)
  const user = await env.DB.prepare(`SELECT users.id, users.name FROM sessions JOIN users ON users.id=sessions.user_id
    WHERE sessions.token_hash=? AND sessions.expires>? AND users.email=? AND (?='' OR users.id=?)`)
    .bind(sessionHash, Date.now(), env.ALLOWED_GOOGLE_EMAIL.trim().toLowerCase(), env.ALLOWED_GOOGLE_SUB ?? '', env.ALLOWED_GOOGLE_SUB ?? '')
    .first<{ id: string; name: string }>()
  if (!user) throw new ApiError(401, 'sign_in_required')
  return { ...user, sessionHash }
}
export async function logout(env: Env, sessionHash: string) {
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(sessionHash).run()
  return new Response('{}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': secureCookie(SID, '', 0) } })
}
