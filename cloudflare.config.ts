import { bindings, defineConfig } from 'cf/config'

const name = process.env.GOALS_WORKER_NAME ?? '67-goals-preview-api'
const database = process.env.GOALS_D1_NAME ?? '67-goals-preview-db'
const bucket = process.env.GOALS_R2_BUCKET

export default defineConfig({
  worker: {
    name,
    entrypoint: './worker/index.ts',
    compatibilityDate: '2026-12-07',
    workersDev: false,
    previewUrls: false,
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: { enabled: true, invocationLogs: false },
      traces: { enabled: true, headSamplingRate: 0.05 },
    },
    triggers: [{ type: 'scheduled', schedule: '19 2 * * *' }],
    env: {
      DB: bindings.d1({ name: database, id: process.env.GOALS_D1_ID }),
      APP_ORIGIN: bindings.text(process.env.GOALS_APP_ORIGIN ?? 'https://invalid.example'),
      PROXY_SECRET: bindings.secret(),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      ALLOWED_GOOGLE_EMAIL: bindings.secret(),
      ...(bucket ? { FILES: bindings.r2({ name: bucket }) } : {}),
      ...(process.env.GOALS_ENABLE_AI === '1' ? { AI: bindings.ai() } : {}),
    },
  },
})
