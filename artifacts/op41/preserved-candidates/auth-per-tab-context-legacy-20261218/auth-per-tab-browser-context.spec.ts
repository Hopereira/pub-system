import { test, expect, BrowserContext, Page } from '@playwright/test';

// This spec is intentionally limited to a loopback synthetic lab. Credentials
// must be provided by the protected local provisioning flow through process
// environment variables; they are never written to storage or emitted.
// The candidate bridge accepts HTTP requests only and rejects WebSocket upgrade;
// this spec makes no WebSocket or real-time delivery certification claim.
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'https://localhost:3445';
test.use({ baseURL, trace: 'off', screenshot: 'off', video: 'off' });
const adminEmail = process.env.E2E_ADMIN_EMAIL || '';
const adminPassword = process.env.E2E_ADMIN_PASSWORD || '';
const waiterEmail = process.env.E2E_GARCOM_EMAIL || '';
const waiterPassword = process.env.E2E_GARCOM_PASSWORD || '';
const tenantSlug = process.env.E2E_TENANT_SLUG || '';
const hasSyntheticCredentials = Boolean(adminEmail && adminPassword && waiterEmail && waiterPassword && tenantSlug);
const SYNTHETIC_EMAIL = /^[^@\s]+@(?:[^@\s]+\.)*(?:local|test|example\.com|example\.invalid)$/i;
const SESSION_ID_KEY = 'pubsystem.session_id';
const ACCESS_TOKEN_KEY = 'access_token';

function assertLoopbackOnly(): void {
  const url = new URL(baseURL);
  if (!['localhost', '127.0.0.1'].includes(url.hostname.toLowerCase())
    || url.protocol !== 'https:' || url.port !== '3445') {
    throw new Error('This E2E is restricted to the isolated loopback HTTPS candidate bridge on port 3445.');
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(tenantSlug)) {
    throw new Error('This E2E requires the synthetic tenant slug from the protected local provisioner.');
  }
  if (!SYNTHETIC_EMAIL.test(adminEmail) || !SYNTHETIC_EMAIL.test(waiterEmail)) {
    throw new Error('This E2E accepts only synthetic .local, .test, example.com, or example.invalid personas.');
  }
}

async function login(page: Page, email: string, password: string, destination: RegExp): Promise<void> {
  await page.goto(`/t/${encodeURIComponent(tenantSlug)}/login`);
  const consentDismiss = page.getByRole('button', { name: /rejeitar e fechar|recusar não essenciais/i }).first();
  try {
    await consentDismiss.waitFor({ state: 'visible', timeout: 5_000 });
    await consentDismiss.click();
  } catch {
    // Consent may already be stored or the banner may not be configured in this lab.
  }
  await page.getByLabel(/e-?mail/i).fill(email);
  await page.getByRole('textbox', { name: /^senha$/i }).fill(password);
  const authRequestPromise = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/auth/login', { timeout: 15_000 });
  const authResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/login', { timeout: 15_000 });
  await page.getByRole('button', { name: /acessar|entrar|login/i }).click();
  const authRequest = await authRequestPromise;
  if (authRequest.headers()['x-tenant-slug']?.toLowerCase() !== tenantSlug.toLowerCase()) {
    await page.getByRole('textbox', { name: /^senha$/i }).fill('').catch(() => undefined);
    throw new Error('Synthetic BFF login did not carry the expected tenant selector.');
  }
  const authResponse = await authResponsePromise;
  if (!authResponse.ok()) {
    const status = authResponse.status();
    await page.getByRole('textbox', { name: /^senha$/i }).fill('').catch(() => undefined);
    throw new Error(`Synthetic BFF login returned HTTP ${status}; origin validation or auth rejected the request.`);
  }
  await expect(page).toHaveURL(destination, { timeout: 15_000 });
}

async function clickLogout(page: Page): Promise<void> {
  const direct = page.getByRole('button', { name: /sair|logout/i }).first();
  if (await direct.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await direct.click();
    return;
  }
  const menu = page.getByRole('button', { name: /menu|usuário|perfil|conta/i }).first();
  if (!(await menu.isVisible({ timeout: 1_000 }).catch(() => false))) {
    const accountTrigger = page.getByRole('button').filter({ has: page.locator('svg.lucide-user') }).first();
    await accountTrigger.click();
    await page.getByRole('menuitem', { name: /sair|logout/i }).click();
    return;
  }
  await menu.click();
  await page.getByRole('menuitem', { name: /sair|logout/i }).click();
}

async function selectedSession(page: Page): Promise<{ sid: string; token: string }> {
  return page.evaluate(({ sidKey, tokenKey }) => ({
    sid: sessionStorage.getItem(sidKey) || '',
    token: sessionStorage.getItem(tokenKey) || '',
  }), { sidKey: SESSION_ID_KEY, tokenKey: ACCESS_TOKEN_KEY });
}

function refreshCookieName(sid: string): string {
  return `__Host-pubsystem-refresh-${sid.toLowerCase()}`;
}

test.describe('Op41 authenticated per-tab contract in a shared BrowserContext', () => {
  test.skip(!hasSyntheticCredentials, 'Set synthetic E2E_ADMIN_* and E2E_GARCOM_* values through the protected local provisioner.');

  test('separates roles and Bearer tokens across tabs while sharing sid-scoped refresh cookies', async ({ browser }) => {
    assertLoopbackOnly();

    const context: BrowserContext = await browser.newContext();
    const adminPage = await context.newPage();
    const waiterPage = await context.newPage();
    const apiObservations: Array<{ actor: 'admin' | 'waiter'; sidMatches: boolean; bearerMatches: boolean }> = [];
    let expectedAdminSid = '';
    let expectedAdminToken = '';
    let expectedWaiterSid = '';
    let expectedWaiterToken = '';
    let refreshCalls = 0;

    const observeRequests = (page: Page, actor: 'admin' | 'waiter') => {
      page.on('request', (request) => {
        const requestUrl = new URL(request.url());
        if (requestUrl.pathname === '/api/auth/refresh') refreshCalls += 1;
        if (!requestUrl.pathname.startsWith('/api/proxy/')) return;
        const headers = request.headers();
        const expectedSid = actor === 'admin' ? expectedAdminSid : expectedWaiterSid;
        const expectedToken = actor === 'admin' ? expectedAdminToken : expectedWaiterToken;
        apiObservations.push({
          actor,
          sidMatches: Boolean(expectedSid && headers['x-session-id'] === expectedSid),
          bearerMatches: Boolean(expectedToken && headers.authorization === `Bearer ${expectedToken}`),
        });
      });
    };

    try {
      await login(adminPage, adminEmail, adminPassword, /\/dashboard/);
      const adminInitial = await selectedSession(adminPage);
      expectedAdminSid = adminInitial.sid;
      expectedAdminToken = adminInitial.token;
      expect(Boolean(adminInitial.sid && adminInitial.token), 'Admin tab stores its own selected sid and access token.').toBe(true);

      await login(waiterPage, waiterEmail, waiterPassword, /\/garcom/);
      const waiterInitial = await selectedSession(waiterPage);
      expectedWaiterSid = waiterInitial.sid;
      expectedWaiterToken = waiterInitial.token;
      expect(Boolean(waiterInitial.sid && waiterInitial.token), 'Waiter tab stores its own selected sid and access token.').toBe(true);
      expect(adminInitial.sid !== waiterInitial.sid, 'Each persona must have a distinct session family.').toBe(true);
      expect(adminInitial.token !== waiterInitial.token, 'Each tab must hold a distinct access token.').toBe(true);

      const sharedRefreshNames = (await context.cookies()).map(({ name }) => name);
      expect(sharedRefreshNames.includes(refreshCookieName(adminInitial.sid)), 'Shared cookie jar retains Admin refresh family.').toBe(true);
      expect(sharedRefreshNames.includes(refreshCookieName(waiterInitial.sid)), 'Shared cookie jar retains Waiter refresh family.').toBe(true);

      observeRequests(adminPage, 'admin');
      observeRequests(waiterPage, 'waiter');
      await adminPage.goto('/dashboard');
      await waiterPage.goto('/garcom');
      await expect(adminPage).toHaveURL(/\/dashboard/);
      await expect(waiterPage).toHaveURL(/\/garcom/);

      // Force only the Admin tab through the real missing-access-token recovery
      // path. The same BrowserContext carries both refresh cookies, so this also
      // checks that the BFF selects the cookie associated with Admin's sid.
      await adminPage.evaluate((key) => sessionStorage.removeItem(key), ACCESS_TOKEN_KEY);
      await adminPage.reload();
      await expect.poll(async () => (await selectedSession(adminPage)).token.length > 0, {
        message: 'Admin access token should be restored from its selected refresh cookie.',
        timeout: 20_000,
      }).toBe(true);
      const adminAfterRefresh = await selectedSession(adminPage);
      expectedAdminToken = adminAfterRefresh.token;
      const waiterAfterAdminRefresh = await selectedSession(waiterPage);
      expect(adminAfterRefresh.sid === adminInitial.sid, 'Admin session id remains selected after refresh.').toBe(true);
      expect(waiterAfterAdminRefresh.sid === waiterInitial.sid, 'Waiter session id remains isolated after Admin refresh.').toBe(true);
      expect(waiterAfterAdminRefresh.token === waiterInitial.token, 'Admin refresh must not replace the Waiter tab token.').toBe(true);
      expect(refreshCalls > 0, 'The browser exercised the BFF refresh endpoint.').toBe(true);
      await adminPage.goto('/dashboard');
      await waiterPage.goto('/garcom');
      await expect(adminPage).toHaveURL(/\/dashboard/);
      await expect(waiterPage).toHaveURL(/\/garcom/);

      // The application reports an unconfirmed logout on transport failure and
      // must keep only the selected tab's state so the user can retry.
      let failedLogoutBoundToWaiter = false;
      await context.route('**/api/auth/logout', async (route) => {
        const headers = route.request().headers();
        failedLogoutBoundToWaiter = headers['x-session-id'] === waiterInitial.sid;
        await route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"synthetic logout failure"}' });
      });
      await clickLogout(waiterPage);
      await expect(waiterPage.getByText(/logout não confirmado/i)).toBeVisible();
      expect(failedLogoutBoundToWaiter, 'The failed logout request targets only the Waiter session.').toBe(true);
      const waiterAfterFailure = await selectedSession(waiterPage);
      expect(waiterAfterFailure.sid === waiterInitial.sid && waiterAfterFailure.token === waiterInitial.token,
        'Unconfirmed logout retains the selected tab session for a safe retry.').toBe(true);
      const cookiesAfterFailure = (await context.cookies()).map(({ name }) => name);
      expect(cookiesAfterFailure.includes(refreshCookieName(waiterInitial.sid)), 'Failed logout does not claim the refresh family was revoked.').toBe(true);

      await context.unroute('**/api/auth/logout');
      await clickLogout(waiterPage);
      await expect(waiterPage).toHaveURL(/\/login/, { timeout: 10_000 });
      const waiterAfterLogout = await selectedSession(waiterPage);
      expect(!waiterAfterLogout.sid && !waiterAfterLogout.token, 'Confirmed logout clears only the selected Waiter tab.').toBe(true);

      const cookiesAfterLogout = (await context.cookies()).map(({ name }) => name);
      expect(!cookiesAfterLogout.includes(refreshCookieName(waiterInitial.sid)), 'Confirmed logout clears the Waiter refresh cookie.').toBe(true);
      expect(cookiesAfterLogout.includes(refreshCookieName(adminInitial.sid)), 'Confirmed Waiter logout leaves Admin refresh cookie intact.').toBe(true);
      const adminStillSelected = await selectedSession(adminPage);
      expect(adminStillSelected.sid === adminInitial.sid && adminStillSelected.token === adminAfterRefresh.token,
        'Confirmed Waiter logout leaves the Admin tab identity and token unchanged.').toBe(true);

      await adminPage.reload();
      await expect(adminPage).toHaveURL(/\/dashboard/, { timeout: 15_000 });
      const finalAdmin = await selectedSession(adminPage);
      expectedAdminToken = finalAdmin.token;
      expect(finalAdmin.sid === adminInitial.sid && Boolean(finalAdmin.token), 'Admin remains authenticated after the other tab logs out.').toBe(true);

      const adminBearerObserved = apiObservations.some((request) => request.actor === 'admin' && request.sidMatches && request.bearerMatches);
      const waiterBearerObserved = apiObservations.some((request) => request.actor === 'waiter' && request.sidMatches && request.bearerMatches);
      expect(adminBearerObserved, 'Admin BFF requests use the matching session id and per-tab Bearer.').toBe(true);
      expect(waiterBearerObserved, 'Waiter BFF requests use the matching session id and per-tab Bearer.').toBe(true);
    } finally {
      await context.close();
    }
  });
});
