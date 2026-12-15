import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { auth, login, openPage, save } from './helpers'

test.skip(process.env.MEMVAULT_VISUAL !== '1', 'Run the screenshot review against a disposable instance')

const viewports = [
  { width: 1920, height: 1080 }, { width: 1440, height: 900 }, { width: 1280, height: 720 },
  { width: 768, height: 1024 }, { width: 390, height: 844 },
]
const themes = ['light', 'dark'] as const
const routes = [
  ['Overview', 'overview'], ['Memories', 'memories'], ['Projects', 'projects'],
  ['Checkpoints', 'checkpoints'], ['AI Connections', 'connections'],
  ['Retrieval Playground', 'playground'], ['Import & Export', 'transfer'],
  ['System Health', 'health'], ['Settings', 'settings'],
] as const
const output = resolve(process.env.MEMVAULT_VISUAL_DIR ?? 'test-results/visual')
const seed = [
  ['Atlas Research', 'The validation corpus excludes records collected before the sensor recalibration.', 'decision', 'verified'],
  ['Atlas Research', 'Record the calibration date in each field collection manifest.', 'task', 'proposed'],
  ['Atlas Research', 'The next release should include source labels in the exported evidence table.', 'note', 'proposed'],
  ['Atlas Research', 'Store run manifests under experiments/archive with the dataset revision.', 'fact', 'verified'],
  ['Relay Infrastructure', 'The backup process writes encrypted snapshots to a separate network volume.', 'fact', 'verified'],
  ['Relay Infrastructure', 'Staging and production use different migration schedules.', 'fact', 'verified'],
  ['Studio Notes', 'Review the revised interview protocol with the research team.', 'task', 'proposed'],
  ['Studio Notes', 'Use consistent filenames for anonymized interview transcripts.', 'preference', 'verified'],
] as const

test('capture the implemented application at five viewports in light and dark', async ({ browser, request }) => {
  // Ten viewport and theme passes over every page, including the documentation site.
  test.setTimeout(Number(process.env.MEMVAULT_VISUAL_TIMEOUT) || 600_000)
  await mkdir(output, { recursive: true })
  for (const project of new Set(seed.map(([name]) => name))) {
    const response = await request.get('/api/project-summaries', { params: { project }, headers: auth() })
    expect(response.ok()).toBeTruthy()
    expect((await response.json()).total, 'Use a fresh disposable instance for the screenshot fixtures').toBe(0)
  }
  for (const theme of themes) {
    for (const viewport of [viewports[1], viewports[4]]) {
      const context = await browser.newContext({ viewport, colorScheme: theme })
      const page = await context.newPage()
      try {
        const label = `${viewport.width}x${viewport.height}-${theme}`
        await login(page)
        await expect(page.getByText('No memories yet')).toBeVisible()
        await capture(page, label, 'overview-empty')
        await openPage(page, 'Projects')
        await expect(page.getByText('No projects yet')).toBeVisible()
        await capture(page, label, 'projects-empty')
        await openPage(page, 'Checkpoints')
        await expect(page.getByText('No checkpoints found')).toBeVisible()
        await capture(page, label, 'checkpoints-empty')
      } finally { await context.close() }
    }
  }
  const previous = await save(request, 'Atlas Research', 'The validation corpus uses the previous sensor calibration.', { source: 'Lab notebook' })
  const replacement = await save(request, 'Atlas Research', 'The validation corpus uses the current sensor calibration.', {
    supersedes: [previous.id], source: 'Calibration report', tags: ['validation', 'calibration'],
    meta: { dataset_revision: '2026-12', evidence: 'Lab calibration report' },
  })
  for (const [project, content, kind, status] of seed) {
    await save(request, project, content, { kind, status, source: 'Workspace notes', tags: ['sample'] })
  }
  for (const goal of ['Prepare the baseline comparison', 'Validate the recalibrated sensor dataset']) {
    const response = await request.post('/api/project-checkpoints', {
      headers: auth(), params: { project: 'Atlas Research' }, data: {
        goal, done: ['Recorded the calibration procedure', 'Checked the ingestion manifest'],
        next_steps: ['Compare the revised dataset with the baseline', 'Review excluded field records'],
        decisions: ['Use the current calibration as the reference'],
        open_questions: ['Do the excluded records need a separate appendix?'],
        files: ['experiments/archive/manifest.json', 'docs/calibration.md'], source: 'Research handoff',
      },
    })
    expect(response.status()).toBe(201)
  }

  for (const theme of themes) {
    for (const viewport of viewports) {
      const context = await browser.newContext({ viewport, colorScheme: theme })
      const page = await context.newPage()
      try {
        const label = `${viewport.width}x${viewport.height}-${theme}`
        await page.goto('/')
        await expect(page.getByRole('heading', { name: 'Sign in to MemVault' })).toBeVisible()
        await capture(page, label, 'sign-in')
        await page.goto('/docs/quickstart')
        await expect(page.getByRole('heading', { name: 'Quickstart', level: 1 })).toBeVisible()
        await capture(page, label, 'docs')
        await page.goto('/docs/api-reference')
        await expect(page.getByRole('heading', { name: 'Create a memory' })).toBeVisible()
        await capture(page, label, 'docs-api')
        await page.goto('/')
        await login(page)
        for (const [name, slug] of routes) {
          if (slug !== 'overview') await openPage(page, name)
          if (slug === 'overview') await expect(page.getByRole('heading', { name: 'Recently updated' })).toBeVisible()
          if (slug === 'memories') {
            await page.getByLabel('Filter by project').fill('atlas research')
            await expect(page.getByRole('button', { name: `Open memory #${replacement.id}` })).toBeVisible()
            await capture(page, label, slug)
            await page.getByRole('button', { name: `Open memory #${replacement.id}` }).click()
            await expect(page.getByText('Calibration report', { exact: true })).toBeVisible()
            await expect(page.getByRole('heading', { name: 'Memories this replaced' })).toBeVisible()
            await capture(page, label, 'memory-detail')
            if (await page.getByRole('button', { name: 'Close memory detail' }).isVisible()) {
              await page.getByRole('button', { name: 'Close memory detail' }).click()
            } else await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
            continue
          }
          if (slug === 'projects') {
            await expect(page.getByRole('link', { name: 'atlas research', exact: true })).toBeVisible()
            await capture(page, label, slug)
            await page.getByRole('link', { name: 'atlas research', exact: true }).click()
            await expect(page.getByRole('heading', { name: 'Compiled context' })).toBeVisible()
            await expect(page.locator('.context-preview')).toContainText('reference')
            await capture(page, label, 'project-detail')
            continue
          }
          if (slug === 'checkpoints') {
            const checkpoint = page.getByRole('button', { name: /Validate the recalibrated sensor dataset/ })
            await expect(checkpoint).toBeVisible()
            if (viewport.width <= 760) {
              await capture(page, label, slug)
              await checkpoint.click()
              await expect(page.getByRole('dialog').getByRole('heading', { name: 'Next steps' })).toBeVisible()
              await capture(page, label, 'checkpoint-detail')
              await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
              continue
            }
          }
          if (slug === 'playground') {
            await page.getByLabel('Project', { exact: true }).fill('atlas research')
            await page.getByLabel('Search query').fill('validation calibration corpus')
            await page.getByLabel('Compare with').selectOption('keyword')
            await page.getByRole('button', { name: 'Run retrieval' }).click()
            await expect(page.locator('.context-preview')).toContainText('sensor dataset')
            await expect(page.locator('.ranked-list')).toHaveCount(2)
          }
          if (slug === 'health') await expect(page.locator('.health-list dd').filter({ hasText: /^Available$/ })).toHaveCount(3)
          await capture(page, label, slug)
        }
        if (viewport.width === 1440 || viewport.width === 390) {
          await captureMemoryStates(page, context, label)
          await context.route('**/health', (route) => route.fulfill({
            status: 503, json: { status: 'error', database: 'unreachable', version: '0.3.0' },
          }))
          await openPage(page, 'System Health')
          await page.getByRole('button', { name: 'Check again' }).click()
          await expect(page.getByRole('alert')).toContainText('Database unavailable')
          await capture(page, label, 'health-error')
        }
      } finally { await context.close() }
    }
  }
})

async function capture(page: Page, label: string, slug: string) {
  await page.mouse.move(1, 1)
  await page.evaluate(() => document.fonts.ready)
  const sizes = await page.evaluate(() => ({
    actual: document.documentElement.scrollWidth, viewport: innerWidth,
    dialogs: Array.from(document.querySelectorAll('[role="dialog"]')).map((element) => element.scrollWidth - element.clientWidth),
  }))
  expect(sizes.actual, `Horizontal overflow on ${label} ${slug}`).toBeLessThanOrEqual(sizes.viewport + 1)
  expect(sizes.dialogs.every((overflow) => overflow <= 1), `Dialog overflow on ${label} ${slug}`).toBeTruthy()
  await page.screenshot({ path: resolve(output, `${label}-${slug}.png`), animations: 'disabled', fullPage: false })
}

async function captureMemoryStates(page: Page, context: BrowserContext, label: string) {
  await openPage(page, 'Memories')
  await page.getByLabel('Filter by project').fill('empty-visual-review')
  await expect(page.getByText('No memories found')).toBeVisible()
  await capture(page, label, 'memories-empty')
  let release = () => {}
  const loading = new Promise<void>((complete) => { release = complete })
  await context.route('**/api/memories?*', async (route) => {
    if (new URL(route.request().url()).searchParams.get('project') === 'loading-visual-review') await loading
    await route.continue()
  })
  const response = page.waitForResponse((response) => response.url().includes('project=loading-visual-review'))
  await page.getByLabel('Filter by project').fill('loading-visual-review')
  await expect(page.getByText('Updating…', { exact: true })).toBeVisible()
  await capture(page, label, 'memories-loading')
  release()
  await response
  await context.unroute('**/api/memories?*')
  await context.route('**/api/memories?*', (route) => new URL(route.request().url()).searchParams.get('project') === 'error-visual-review'
    ? route.fulfill({ status: 503, json: { detail: 'Database operation failed' } })
    : route.continue())
  await page.getByLabel('Filter by project').fill('error-visual-review')
  await expect(page.getByRole('alert')).toContainText('Database operation failed')
  await capture(page, label, 'memories-error')
}
