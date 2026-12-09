import type { Ai, D1Database, R2Bucket } from '@cloudflare/workers-types'

export type Env = {
  DB: D1Database
  FILES?: R2Bucket
  AI?: Ai
  APP_ORIGIN: string
  PROXY_SECRET: string
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  ALLOWED_GOOGLE_EMAIL: string
  ALLOWED_GOOGLE_SUB?: string
}
export const SID = '__Host-goals_session'
export const STATE = '__Host-goals_oauth'
export const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
export const json = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' },
})
export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code) }
}
export function requireInput(condition: unknown): asserts condition {
  if (!condition) throw new ApiError(400, 'invalid_input')
}
export async function readBytes(request: Request, max: number) {
  const declared = request.headers.get('Content-Length')
  if (declared && Number(declared) > max) throw new ApiError(413, 'too_large')
  const stream = request.body?.getReader()
  if (!stream) throw new ApiError(400, 'missing_body')
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await stream.read()
    if (done) break
    size += value.byteLength
    if (size > max) { await stream.cancel(); throw new ApiError(413, 'too_large') }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  return bytes
}
export async function readJson(request: Request): Promise<unknown> {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') throw new ApiError(415, 'unsupported_type')
  const bytes = await readBytes(request, 48 * 1024)
  try { return JSON.parse(new TextDecoder().decode(bytes)) }
  catch { throw new ApiError(400, 'invalid_json') }
}
export function fields(value: unknown): Record<string, unknown> {
  requireInput(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}
export function string(value: unknown, max: number) {
  requireInput(typeof value === 'string' && value.length <= max)
  return value.trim()
}
