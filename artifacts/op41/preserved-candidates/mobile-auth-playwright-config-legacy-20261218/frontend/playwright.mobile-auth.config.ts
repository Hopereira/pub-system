import { defineConfig, devices } from '@playwright/test';

const configuredBaseUrl = process.env.PLAYWRIGHT_BASE_URL;
if (!configuredBaseUrl) {
  throw new Error('PLAYWRIGHT_BASE_URL must point to the already-running HTTPS candidate runtime.');
}

const target = new URL(configuredBaseUrl);
if (
  target.protocol !== 'https:' ||
  !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
) {
  throw new Error('Mobile authenticated render accepts only a verified HTTPS loopback runtime.');
}

export default defineConfig({
  testDir: './e2e',
  testMatch: ['mobile-funcionario-authenticated.spec.ts'],
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  timeout: 120_000,
  globalTimeout: 180_000,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: configuredBaseUrl,
    ignoreHTTPSErrors: false,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [{ name: 'chromium-mobile-authenticated', use: { ...devices['Desktop Chrome'] } }],
});
