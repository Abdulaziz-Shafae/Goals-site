import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export default defineConfig(async () => {
  if (process.env.CLOUDFLARE_VITE_FORCE_BUILD_OUTPUT === 'true') {
    const { cloudflare } = await import('@cloudflare/vite-plugin')
    return { plugins: [cloudflare()] }
  }
  return { plugins: [react(), {
    name: 'goals-service-worker',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const revision = createHash('sha256').update(Object.keys(bundle).sort().join('\n')).digest('hex').slice(0, 16)
        const source = readFileSync(new URL('./pwa/sw.js', import.meta.url), 'utf8')
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: source.replace('__BUILD_REVISION__', revision) })
      },
    },
  }] }
})
