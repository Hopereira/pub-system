import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright Configuration for Pub System E2E Tests
 * @see https://playwright.dev/docs/test-configuration
 *
 * Projetos:
 *   public-smoke — chromium-only, apenas public-smoke.spec.ts (zero credenciais — CI seguro)
 *   smoke        — chromium-only, apenas testes marcados com @smoke (requer credenciais E2E)
 *   chromium     — suite completa, Chrome (execução local)
 *   firefox      — suite completa, Firefox (execução local)
 *   webkit       — suite completa, Safari (execução local)
 *
 * Scripts:
 *   npm run test:e2e:public-smoke — zero credenciais, roda no CI
 *   npm run test:e2e:smoke        — @smoke completo (requer .env.e2e + seed:e2e)
 *   npm run test:e2e              — suite completa (chromium)
 *   npm run test:e2e:ui           — Playwright UI mode
 *   npm run test:e2e:headed       — headed mode
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/*.spec.ts'],
  globalSetup: './e2e/next-server.setup.cjs',
  globalTeardown: './e2e/next-server.teardown.cjs',
  timeout: 30_000,
  // Reserve 180s for fixture, kitchen, delivery, and reconciliation, plus 30s for suite finalization.
  // Fixture requests, operations, stages, kitchen, and cleanup still keep their tighter local deadlines.
  globalTimeout: 210_000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['list'],
  ],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    // Não salvar dados sensíveis no trace
    launchOptions: {
      slowMo: process.env.CI ? 0 : 50,
    },
  },

  projects: [
    {
      name: 'public-smoke',
      testMatch: ['**/specs/public-smoke.spec.ts'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'smoke',
      grep: /@smoke/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
});
