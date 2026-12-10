import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  use: { baseURL: 'http://127.0.0.1:4183', screenshot: 'only-on-failure' },
  webServer: [
    { command: 'npm run dev -- --host 127.0.0.1 --port 4183 --strictPort --bypass-lock', url: 'http://127.0.0.1:4183', reuseExistingServer: false, timeout: 90_000 },
    { command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4184 --strictPort', url: 'http://127.0.0.1:4184', reuseExistingServer: false, timeout: 90_000 },
  ],
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
    ...(process.env.GOALS_TEST_WEBKIT ? [{ name: 'mobile-webkit', use: devices['iPhone 13'] }] : []),
  ],
})
