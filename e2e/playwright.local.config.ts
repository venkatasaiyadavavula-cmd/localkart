import { defineConfig } from '@playwright/test';

/** Local-only configuration for mocked seller/location tests; never defaults to production. */
export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: 'list',
  outputDir: './test-results/local-run',
  use: {
    baseURL: process.env.SITE_URL || 'http://127.0.0.1:3100',
    viewport: { width: 390, height: 844 },
    launchOptions: {
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    },
  },
});
