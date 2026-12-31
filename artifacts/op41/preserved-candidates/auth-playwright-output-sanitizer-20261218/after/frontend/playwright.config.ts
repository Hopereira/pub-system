import { defineConfig, devices } from '@playwright/test';
const baseURL = process.env.PLAYWRIGHT_BASE_URL;
let parsedBaseURL: URL;
try { parsedBaseURL = new URL(baseURL || ''); } catch { throw new Error('Expected normal verified HTTPS loopback on port 3445.'); }
if (parsedBaseURL.protocol !== 'https:' || !['localhost', '127.0.0.1'].includes(parsedBaseURL.hostname)
  || parsedBaseURL.port !== '3445' || parsedBaseURL.pathname !== '/' || parsedBaseURL.search || parsedBaseURL.hash
  || parsedBaseURL.username || parsedBaseURL.password) {
  throw new Error('Expected normal verified HTTPS loopback on port 3445.');
}
export default defineConfig({
  testDir: './e2e',
  testMatch: ['auth.spec.ts'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  globalTimeout: 600_000,
  reporter: ['./op41-sanitized-reporter.cjs'],
  use: { ...devices['Desktop Chrome'], baseURL, ignoreHTTPSErrors: false, trace: 'off', screenshot: 'off', video: 'off' },
  projects: [{ name: 'chromium-auth-https', use: { ...devices['Desktop Chrome'] } }],
});
