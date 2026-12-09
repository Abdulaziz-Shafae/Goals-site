import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { include: ['tests/**/*.test.{ts,tsx,mjs}'], testTimeout: 30_000, hookTimeout: 30_000 } })
