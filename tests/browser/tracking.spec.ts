import { expect, test } from '@playwright/test'
import { defaultPreferences, goalDefaults, type Board } from '../../src/model'
import type { TrackingRecord } from '../../src/tracking'

test('numbered controls fill their row and keep independent state after reload', async ({ page, isMobile }) => {
  const goal = goalDefaults()
  const data: Board = { preferences: defaultPreferences, goals: [{ ...goal, title: 'Numbered tracker example', records: [],
    tracker: { kind: 'items', groups: [
      { id: 'a', label: 'Group A', rows: [{ id: 'main', count: 2 }] },
      { id: 'b', label: 'Group B', rows: [{ id: 'main', count: 10 }] },
    ] },
  }] }
  await page.route('**/api/board', route => route.fulfill({ json: data }))
  await page.route('**/api/goals/*/tracking/*', async route => {
    const record = route.request().postDataJSON() as TrackingRecord
    const existing = data.goals[0].records ?? []
    data.goals[0].records = [...existing.filter(item => item.id !== record.id), record]
    await route.fulfill({ json: data })
  })
  await page.setViewportSize({ width: 320, height: 850 })
  await page.goto('/goals/' + goal.id)
  const tenth = page.getByRole('button', { name: 'Group B · Item · 10', exact: true })
  const fourth = page.getByRole('button', { name: 'Group B · Item · 4', exact: true })
  const first = page.getByRole('button', { name: 'Group B · Item · 1', exact: true })
  if (isMobile) await tenth.tap()
  else await tenth.click()
  await expect(tenth).toHaveAttribute('aria-pressed', 'true')
  await expect(first).toHaveAttribute('aria-pressed', 'false')
  await fourth.click()
  await expect(fourth).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(tenth).toHaveAttribute('aria-pressed', 'true')
  await fourth.click()
  await expect(fourth).toHaveAttribute('aria-pressed', 'false')
  const box = await tenth.boundingBox()
  const row = await page.locator('.piece-row').last().boundingBox()
  const wide = await page.getByRole('button', { name: 'Group A · Item · 2', exact: true }).boundingBox()
  expect(box && row && wide).toBeTruthy()
  expect(Math.abs(box!.x + box!.width - row!.x - row!.width)).toBeLessThan(1)
  expect(box!.width).toBeGreaterThanOrEqual(44)
  expect(wide!.width).toBeGreaterThan(box!.width * 2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
