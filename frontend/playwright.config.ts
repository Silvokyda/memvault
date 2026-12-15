import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results/playwright',
  timeout: 45_000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  // Raise for a test instance whose database is remote (several round trips per request).
  expect: { timeout: Number(process.env.MEMVAULT_EXPECT_TIMEOUT) || 5_000 },
  reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.MEMVAULT_TEST_URL ?? 'http://127.0.0.1:8000',
    channel: process.env.PLAYWRIGHT_CHROME_CHANNEL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
})
