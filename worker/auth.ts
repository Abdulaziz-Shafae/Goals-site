import { ApiError, SID, fields, readJson, requireInput, type Env } from './types'

const encoder = new TextEncoder()
const SESSION_AGE = 45 * 24 * 60 * 60
const PASSWORD_ITERATIONS = 100_000
const verifierPattern = /^pbkdf2-sha256\$100000\$([a-f0-9]{32})\$([a-f0-9]{64})$/
const secureCookie = (value: string, age: number) =>
  `${SID}=${value}; Max-Age=${age}; Path=/; Secure; HttpOnly; SameSite=Strict`
const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const unhex = (value: string) => Uint8Array.from(value.match(/../g) ?? [], byte => Number.parseInt(byte, 16))
const sessionHash = async (verifier: string, token: string) => hex(await digest(verifier + ':' + token))
const sessionToken = () => hex(crypto.getRandomValues(new Uint8Array(32)))

function cookie(request: Request) {
  const value = request.headers.get('Cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(SID + '='))?.slice(SID.length + 1) ?? ''
  return /^[a-f0-9]{64}$/.test(value) ? value : ''
}

export async function matchesSecret(expected: string, actual: string) {
  if (!expected || !actual) return false
  const key = await crypto.subtle.importKey('raw', encoder.encode(expected), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(expected))
  return crypto.subtle.verify('HMAC', key, signature, encoder.encode(actual))
}

export async function rate(env: Env, subject: string, size: number, maximum: number) {
  const bucket = Math.floor(Date.now() / size) * size
  const result = await env.DB.prepare(`INSERT INTO rate_limits VALUES (?,?,1)
    ON CONFLICT(subject,bucket) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits`)
    .bind(subject, bucket, maximum).first()
  if (!result) throw new ApiError(429, 'rate_limited')
}

function sessionResponse(token: string, age: number) {
  return Response.json({}, { headers: {
    'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'Set-Cookie': secureCookie(token, age),
  } })
}

export async function login(request: Request, env: Env) {
  const verifier = env.OWNER_PASSWORD_HASH ?? ''
  const match = verifierPattern.exec(verifier)
  if (!match) throw new ApiError(503, 'sign_in_unconfigured')
  const { password } = fields(await readJson(request, 2048))
  requireInput(typeof password === 'string' && password.length > 0 && encoder.encode(password).length <= 256)

  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const ipKey = await sessionHash(env.PROXY_SECRET, ip)
  const window = 10 * 60 * 1000
  await rate(env, 'password:ip:' + ipKey, window, 5)
  await rate(env, 'password:owner', window, 60)

  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const result = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: unhex(match[1]), iterations: PASSWORD_ITERATIONS,
  }, key, 256)
  if (!(await matchesSecret(match[2], hex(new Uint8Array(result))))) throw new ApiError(401, 'invalid_password')

  // Keep the existing owner identifier so D1 and R2 records retain their keys.
  await env.DB.prepare("INSERT INTO users(id) SELECT 'owner' WHERE NOT EXISTS (SELECT 1 FROM users)").run()
  const owners = await env.DB.prepare('SELECT id FROM users LIMIT 2').all<{ id: string }>()
  if (owners.results.length !== 1) throw new ApiError(503, 'owner_data_unconfigured')
  const token = sessionToken()
  const now = Date.now()
  const prior = cookie(request)
  const owner = owners.results[0].id
  const operations = [env.DB.prepare('INSERT INTO sessions VALUES (?,?,?)')
    .bind(await sessionHash(verifier, token), owner, now + SESSION_AGE * 1000)]
  if (prior) operations.push(env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sessionHash(verifier, prior)))
  await env.DB.batch(operations)
  return sessionResponse(token, SESSION_AGE)
}

export async function identity(request: Request, env: Env) {
  const token = cookie(request)
  const verifier = env.OWNER_PASSWORD_HASH ?? ''
  if (!token || !verifierPattern.test(verifier)) throw new ApiError(401, 'sign_in_required')
  const hash = await sessionHash(verifier, token)
  const session = await env.DB.prepare('SELECT user_id AS id FROM sessions WHERE token_hash=? AND expires>?')
    .bind(hash, Date.now()).first<{ id: string }>()
  if (!session) throw new ApiError(401, 'sign_in_required')
  return { id: session.id, sessionHash: hash }
}

export async function logout(env: Env, hash: string) {
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(hash).run()
  return sessionResponse('', 0)
}
