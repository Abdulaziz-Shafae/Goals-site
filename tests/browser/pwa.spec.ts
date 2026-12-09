import { expect, test } from '@playwright/test'

test('caches the production shell without caching private responses', async ({ page, context }) => {
  await page.route('**/api/board', route => route.fulfill({ status: 200, json: {
    goals: [], preferences: { lang: 'en', theme: 'dark', ai: false },
  } }))
  await page.goto('http://127.0.0.1:4184/?demo', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Your goals' })).toBeVisible()
  await expect(page.getByText('Demo board', { exact: true })).toHaveCount(0)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  const requests = await page.evaluate(async () => {
    const keys = await caches.keys()
    return (await Promise.all(keys.map(async key => (await (await caches.open(key)).keys()).map(request => new URL(request.url).pathname)))).flat()
  })
  expect(requests).toContain('/')
  expect(requests.some(path => path.startsWith('/api/'))).toBe(false)
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('You’re offline. Reconnect to view or change your goals.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add goal' })).toHaveCount(0)
})
