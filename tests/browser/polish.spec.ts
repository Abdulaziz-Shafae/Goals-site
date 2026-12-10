import { expect, test, type Page } from '@playwright/test'
import { covers } from '../../src/covers'
import { defaultPreferences, goalDefaults, type Board, type Goal } from '../../src/model'

const titles = ['Buy a car or motorcycle', 'Complete 7 freelance projects', 'Land a full-time job',
  'Complete the RX-7', 'Participate in Misk Art Week', 'Create the wallets artwork',
  'Complete 16 art commissions', 'Launch my art website']
const arabic = ['شراء سيارة أو دراجة نارية', 'إكمال ٧ مشاريع مستقلة', 'الحصول على وظيفة بدوام كامل',
  'إكمال RX-7', 'المشاركة في أسبوع مسك للفنون', 'إنجاز العمل الفني للمحافظ',
  'إكمال ١٦ طلبًا فنيًا', 'إطلاق موقعي الفني']
const milestones = ['Art direction', 'Requirements', 'UI/UX Design', 'Development',
  'Content & Products', 'Payments & Orders', 'Testing & Launch']
const widths = [320, 360, 375, 390, 393, 402, 414, 430, 768, 1024, 1280, 1440, 1920]

function fixture(): Board {
  const goals = titles.map((title, order): Goal => ({
    ...goalDefaults(), id: 'goal-' + order, title, titleAr: arabic[order], order, cover: covers[order].id,
  }))
  goals[0] = { ...goals[0], method: 'financial', target: 40000, start: 3500 }
  goals[1].tracker = { kind: 'two-stage', target: 7, first: 'Agreements', last: 'Delivered', firstWeight: 50, finance: false }
  goals[2].salaryMinor = 1200000
  goals[3].tracker = { kind: 'items', groups: [{ id: 'shell', label: 'Body panels', rows: [
    { id: 'original', label: 'Original', count: 10 }, { id: 'mirrored', label: 'Mirrored', count: 10 },
  ] }] }
  goals[6].tracker = { kind: 'two-stage', target: 16, first: 'Agreements', last: 'Delivered', firstWeight: 50, finance: true }
  goals[6].records = [{ id: 'sample-order', kind: 'order', title: 'Sample landscape', client: '', artwork: 'Acrylic',
    agreed: '2027-01-03', delivered: '', minor: 125000, notes: '', link: '', attachment: '' }]
  goals[7].tracker = { kind: 'items', groups: [], stages: milestones.map((label, i) => ({ id: 'stage-' + i, label, weight: 1 })) }
  goals.push({ ...goalDefaults(), id: 'weekly', parent: goals[2].id, title: 'Weekly job applications', tracker: { kind: 'weekly', target: 5 },
    records: [{ id: 'previous', kind: 'activity', title: 'Frontend engineer', company: 'Sample studio', day: '2027-01-03',
      status: 'applied', notes: '', link: '' }] })
  return { goals, preferences: { ...defaultPreferences, theme: 'dark' } }
}

async function setup(page: Page, data: Board) {
  await page.clock.setFixedTime(new Date('2027-01-10T09:00:00Z'))
  await page.route('**/api/board', route => route.fulfill({ json: data }))
  await page.route('**/api/preferences', route => {
    data.preferences = route.request().postDataJSON()
    return route.fulfill({ json: data })
  })
  await page.route('**/api/goals/*/tracking/*', route => {
    const goal = data.goals.find(item => route.request().url().includes('/goals/' + item.id + '/'))!
    const record = route.request().postDataJSON()
    goal.records = [...(goal.records ?? []).filter(item => item.id !== record.id), record]
    return route.fulfill({ json: data })
  })
  await page.route('**/api/goals/*', route => {
    const draft = route.request().postDataJSON()
    const goal = data.goals.find(item => item.id === draft.id)!
    Object.assign(goal, draft)
    return route.fulfill({ json: data })
  })
}

const noOverflow = (page: Page) => expect(page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).resolves.toBe(true)
const atTop = (page: Page) => expect.poll(() => page.evaluate(() => scrollY)).toBe(0)

test('resets scroll on full pages and restores the board after back navigation', async ({ page }) => {
  await setup(page, fixture())
  await page.setViewportSize({ width: 390, height: 780 })
  await page.goto('/')
  const job = page.getByRole('link', { name: titles[2] })
  await job.scrollIntoViewIfNeeded()
  const boardY = await page.evaluate(() => scrollY)
  expect(boardY).toBeGreaterThan(0)
  await job.click()
  await expect(page.getByRole('heading', { name: titles[2] })).toBeVisible()
  await atTop(page)
  const nested = page.getByRole('link', { name: 'Weekly job applications' })
  await nested.scrollIntoViewIfNeeded()
  await nested.click()
  await atTop(page)
  await page.goBack()
  await atTop(page)
  await page.goBack()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(boardY)
  await page.goForward()
  await atTop(page)
  await page.getByRole('link', { name: 'Back', exact: true }).click()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(boardY)
  await page.goto('/goals/goal-0')
  await atTop(page)
  await page.getByRole('button', { name: 'Edit goal' }).click()
  await atTop(page)
  await page.keyboard.press('Escape')
  await atTop(page)
})

test('audits eight covers, mobile detail layouts, trackers, and RTL appearance', async ({ page }, info) => {
  test.setTimeout(150_000)
  const data = fixture()
  await setup(page, data)
  const capture = (name: string, fullPage = true) => page.screenshot({ path: info.outputPath(name + '.png'), fullPage, animations: 'disabled', scale: 'css' })
  await page.goto('/')
  await expect(page.locator('.card-cover img')).toHaveCount(8)
  await expect(page.getByText('8.75%', { exact: true })).toBeVisible()
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 })
    await noOverflow(page)
    if (info.project.name === 'mobile' && [320, 390, 430, 1440].includes(width)) {
      for (const cover of await page.locator('.card-cover img').all()) {
        await cover.scrollIntoViewIfNeeded()
        await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
      }
      await page.evaluate(() => window.scrollTo(0, 0))
      await capture('board-' + width)
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 })
    for (const [index, title] of titles.entries()) {
      await page.goto('/goals/goal-' + index)
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      await atTop(page)
      await noOverflow(page)
      if (width === 390 && info.project.name === 'mobile') {
        await expect.poll(() => page.locator('.detail-cover img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
        await capture('detail-' + index)
      }
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/goals/goal-7')
  await expect(page.getByRole('heading', { name: 'Milestones' })).toBeVisible()
  for (const name of milestones) await expect(page.getByRole('progressbar', { name, exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Numbered items' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit stage' }).first().click()
  await page.getByLabel('Percentage').fill('100')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('progressbar', { name: 'Overall progress' })).toHaveJSProperty('value', 100 / 7)

  await page.goto('/goals/weekly')
  await page.getByLabel('Week beginning').selectOption('2027-01-03')
  await expect(page.getByText('Frontend engineer')).toBeVisible()
  if (info.project.name === 'mobile') await capture('job-applications')
  await page.getByRole('button', { name: 'Add application' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await noOverflow(page)
  if (info.project.name === 'mobile') await capture('application-form', false)

  await page.goto('/goals/goal-6')
  await page.getByText('Costs and working time', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Start timer' })).toBeVisible()
  if (info.project.name === 'mobile') await capture('commission-finances-and-timer')
  await page.getByRole('button', { name: 'Add expense' }).click()
  await expect(page.getByLabel('Amount', { exact: true })).toHaveAttribute('inputmode', 'decimal')
  if (info.project.name === 'mobile') await capture('commission-expense-form', false)
  await page.getByLabel('Expense name').fill('Test paint')
  await page.getByLabel('Amount', { exact: true }).fill('12.50')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Test paint')).toBeVisible()

  await page.goto('/')
  await page.getByRole('button', { name: 'Language' }).click()
  await page.getByRole('button', { name: 'المظهر' }).click()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await noOverflow(page)
  if (info.project.name === 'mobile') await capture('arabic-light-board', false)
})

test('falls back on image errors and supports changing or removing covers without uploads', async ({ page }) => {
  const data = fixture()
  await setup(page, data)
  await page.route('**/covers/vehicle-*.webp', route => route.abort())
  await page.goto('/goals/goal-0')
  await expect(page.locator('.detail-cover img')).toHaveCount(0)
  await expect(page.locator('.detail-cover')).toBeVisible()
  await page.getByRole('button', { name: 'Edit goal' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Cover image', { exact: true }).click()
  await expect(dialog.locator('input[type=file]')).toHaveCount(0)
  await dialog.getByLabel('Choose cover').selectOption('builtin:gallery')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.detail-cover img')).toHaveAttribute('src', /gallery/)
  await page.getByRole('button', { name: 'Edit goal' }).click()
  await dialog.getByText('Cover image', { exact: true }).click()
  await dialog.getByLabel('Choose cover').selectOption('')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.detail-cover')).toHaveCount(0)
  await expect(page.getByText('8.75%', { exact: true })).toBeVisible()
})
test('displays a persisted timer accurately when the mobile page is reopened', async ({ page }) => {
  const data = fixture()
  await setup(page, data)
  const start = Date.parse('2027-01-10T08:59:00Z')
  data.timer = { id: 'timer', goal: 'goal-6', order: 'sample-order', started: start, running: start, elapsed: 0, revision: 0 }
  await page.goto('/goals/goal-6')
  await page.getByText('Costs and working time', { exact: true }).click()
  await expect(page.locator('.timer-controls strong')).toHaveText('00:01:00')
  await page.clock.setFixedTime(new Date('2027-01-10T09:04:00Z'))
  await page.reload()
  await page.getByText('Costs and working time', { exact: true }).click()
  await expect(page.locator('.timer-controls strong')).toHaveText('00:05:00')
  if (test.info().project.name === 'mobile') {
    await page.locator('.timer-controls').screenshot({ path: test.info().outputPath('timer-running.png'), scale: 'css' })
  }
})
