import { expect, type APIRequestContext, type Page } from '@playwright/test'

export const token = () => {
  const value = process.env.MEMVAULT_TEST_TOKEN
  if (!value) throw new Error('Set MEMVAULT_TEST_TOKEN for a disposable MemVault instance.')
  return value
}

export const auth = () => ({ Authorization: `Bearer ${token()}` })

export async function login(page: Page) {
  await page.goto('/')
  await page.getByLabel('Instance API token').fill(token())
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible()
}

export async function openPage(page: Page, name: string) {
  const menu = page.getByRole('button', { name: 'Open navigation' })
  if (await menu.isVisible()) await menu.click()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name, exact: true }).click()
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible()
}

export async function save(request: APIRequestContext, project: string, content: string, fields: Record<string, unknown> = {}) {
  const response = await request.post('/api/memories', { headers: auth(), data: { project, content, ...fields } })
  expect(response.status(), await response.text()).toBe(201)
  return (await response.json()).memory as { id: number }
}
