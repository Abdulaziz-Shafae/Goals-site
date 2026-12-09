type PagesContext = { request: Request; env: { API: { fetch(request: Request): Promise<Response> }; PROXY_SECRET: string } }

export async function onRequest({ request, env }: PagesContext) {
  if (!env.API || !env.PROXY_SECRET) return Response.json({ error: 'api_unavailable' }, { status: 503 })
  const headers = new Headers(request.headers)
  headers.set('X-Goals-Proxy', env.PROXY_SECRET)
  return env.API.fetch(new Request(request, { headers }))
}
