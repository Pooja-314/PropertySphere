import { defineConfig } from '@playwright/test';
// Runs against a live stack (docker compose up, or the local dev servers). BASE_URL defaults to the web app.
export default defineConfig({
  testDir: 'e2e', timeout: 30_000, retries: process.env.CI ? 1 : 0, reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:3000', trace: 'retain-on-failure', screenshot: 'only-on-failure',
    ...(process.env.CHROME_PATH ? { launchOptions: { executablePath: process.env.CHROME_PATH } } : {}) },
});
