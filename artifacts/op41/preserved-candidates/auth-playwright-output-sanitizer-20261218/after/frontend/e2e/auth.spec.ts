import { test, expect, Browser, BrowserContext, Page, Route } from '@playwright/test';
import { loginAsAdmin, loginAsGarcom, loginAsSuperAdmin, logout } from './helpers/personas';

function expectSafe(condition: boolean, code: string) {
  expect(condition, code).toBe(true);
}

function hasNoTokenFields(value: unknown): boolean {
  return !/(?:access_token|refresh_token|Bearer\s)/i.test(JSON.stringify(value));
}

test.use({ trace: 'off', video: 'off', screenshot: 'off' });

async function safeProfileSession(page: Page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
    return { status: response.status, body: await response.json() };
  });
}

async function profileCookie(context: BrowserContext) {
  return (await context.cookies()).find((cookie) => cookie.name === '__Host-pubsystem-session');
}

/**
 * Auth — Smoke Tests @smoke
 * Cobertura: login, logout, rota protegida, credencial inválida
 */
test.describe('Auth — Smoke', () => {
  test('@smoke página de login carrega', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByLabel(/e-?mail/i)).toBeVisible();
    await expect(page.getByLabel('Senha', { exact: true })).toHaveCount(1);
    await expect(page.getByLabel('Senha', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /acessar|entrar|login/i })).toBeVisible();
  });

  test('@smoke credencial inválida mostra mensagem amigável', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel(/e-?mail/i).fill('invalido@teste.invalid');
    await page.getByLabel('Senha', { exact: true }).fill('senhaerrada123');
    await page.getByRole('button', { name: /acessar|entrar|login/i }).click();
    await expect(
      page.getByText(/credenciais|inválid|incorret|erro|não encontrado/i),
    ).toBeVisible({ timeout: 8_000 });
    // Confirma que continua na página de login
    await expect(page).toHaveURL(/\/login/, { timeout: 3_000 });
  });

  test('@smoke rota protegida redireciona para login sem autenticação', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/, { timeout: 8_000 });
  });

  test('@smoke rota super-admin redireciona para a rota pública sem autenticação', async ({ page }) => {
    await page.goto('/super-admin');
    await expect(page).toHaveURL(/\/\?redirect=%2Fsuper-admin/, { timeout: 8_000 });
  });
});

/**
 * Auth — Login por persona
 * Valida redirecionamento correto por cargo após login.
 * Depende de variáveis E2E_*_EMAIL/PASSWORD.
 */
test.describe('Auth — Login por persona', () => {
  test.skip(
    !process.env.E2E_ADMIN_EMAIL,
    'Pulado: E2E_ADMIN_EMAIL não definido — configurar .env.e2e',
  );

  test('Admin → redireciona para /dashboard', async ({ page }) => {
    await loginAsAdmin(page);
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });
  });

  test('Super Admin → redireciona para /super-admin', async ({ page }) => {
    test.skip(!process.env.E2E_SUPERADMIN_EMAIL, 'Pulado: E2E_SUPERADMIN_EMAIL não definido');
    await loginAsSuperAdmin(page);
    await expect(page).toHaveURL(/\/super-admin/, { timeout: 10_000 });
  });

  test('Admin pode fazer logout e voltar para /login', async ({ page }) => {
    await loginAsAdmin(page);
    await logout(page);
    await expect(page).toHaveURL(/\/login/, { timeout: 8_000 });
  });

  test('após logout, rota protegida redireciona para login', async ({ page }) => {
    await loginAsAdmin(page);
    await logout(page);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/, { timeout: 8_000 });
  });
});

test.describe('Auth — isolamento da área SUPER_ADMIN', () => {
  test('GARÇOM recebe 403 sem dados da plataforma e é redirecionado ao abrir SUPER_ADMIN', async ({ page }) => {
    test.skip(!process.env.E2E_GARCOM_EMAIL || !process.env.E2E_GARCOM_PASSWORD, 'Pulado: credenciais sintéticas de Garçom não definidas');
    await loginAsGarcom(page);
    const session = await safeProfileSession(page);
    expect(session.status).toBe(200);
    expect(String(session.body.user.cargo ?? session.body.user.role)).toMatch(/gar[cç]om/i);

    const denyPlatformApi = async (path: string, sid: string) => page.evaluate(async ({ path, sid }) => {
      const response = await fetch(path, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-Expected-Session-ID': sid },
      });
      const body = await response.json().catch(() => null);
      return { status: response.status, body };
    }, { path, sid });

    const expectDeniedWithoutData = (status: number, body: unknown) => {
      expect(status).toBe(403);
      expectSafe(body.statusCode === 403, 'AUTH_RC02_DENIED_BODY_STATUS_01');
      if (body && typeof body === 'object') {
        expect(Object.keys(body)).not.toEqual(expect.arrayContaining(['data', 'tenants', 'metrics', 'latestBackup']));
      }
      expectSafe(hasNoTokenFields(body), 'AUTH_RC02_TOKEN_BODY_01');
    };

    const directApi = await denyPlatformApi('/api/proxy/super-admin/tenants', session.body.session_id);
    expectDeniedWithoutData(directApi.status, directApi.body);

    const apiResponses: Array<Promise<{ path: string; status: number; body: unknown }>> = [];
    page.on('response', (response) => {
      const path = new URL(response.url()).pathname;
      if (!['/api/proxy/super-admin/metrics', '/api/proxy/super-admin/tenants', '/api/proxy/super-admin/backups/status'].includes(path)) return;
      apiResponses.push(response.json().catch(() => null).then((body) => ({ path, status: response.status(), body })));
    });

    await page.goto('/super-admin');
    await expect(page).toHaveURL(/\/dashboard(?:\/|$|\?)/, { timeout: 10_000 });
    await expect.poll(() => apiResponses.length, { timeout: 10_000 }).toBe(3);
    const pageApiResults = await Promise.all(apiResponses);
    expect(pageApiResults.map(({ path }) => path).sort()).toEqual([
      '/api/proxy/super-admin/backups/status',
      '/api/proxy/super-admin/metrics',
      '/api/proxy/super-admin/tenants',
    ]);
    for (const result of pageApiResults) expectDeniedWithoutData(result.status, result.body);
  });
});

/** One browser profile has one identity shared by all its tabs. */
test.describe('Auth — identidade única por perfil', () => {
  test.skip(
    !process.env.E2E_ADMIN_EMAIL || !process.env.E2E_ADMIN_PASSWORD,
    'Pulado: credenciais de Admin não definidas',
  );

  test('todas as abas do perfil compartilham a sessão HttpOnly e não expõem tokens', async ({ browser }: { browser: Browser }) => {
    test.skip(!process.env.E2E_GARCOM_EMAIL || !process.env.E2E_GARCOM_PASSWORD, 'Pulado: credenciais de Garçom não definidas');
    const context = await browser.newContext();
    const pageAdmin = await context.newPage();
    let webSocketCount = 0;
    let webSocketCloseCount = 0;
    pageAdmin.on('websocket', (socket) => {
      webSocketCount += 1;
      socket.on('close', () => { webSocketCloseCount += 1; });
    });
    const loginBodies: unknown[] = [];
    pageAdmin.on('response', async (response) => {
      if (new URL(response.url()).pathname === '/api/auth/login') {
        loginBodies.push(await response.json().catch(() => null));
      }
    });

    try {
      await loginAsAdmin(pageAdmin);
      const firstSession = await safeProfileSession(pageAdmin);
      expect(firstSession.status).toBe(200);
      expectSafe(Boolean(firstSession.body.user.id), 'AUTH_RC02_USER_ID_PRESENT_01');
      expectSafe(!Object.prototype.hasOwnProperty.call(firstSession.body, 'access_token'), 'AUTH_RC02_TOKEN_FIELD_01');
      expectSafe(!Object.prototype.hasOwnProperty.call(firstSession.body, 'refresh_token'), 'AUTH_RC02_TOKEN_FIELD_02');
      const initialCookie = await profileCookie(context);
      expectSafe(Boolean(initialCookie && initialCookie.httpOnly && initialCookie.secure && initialCookie.sameSite === 'Lax' && initialCookie.path === '/'), 'AUTH_RC02_COOKIE_FLAGS_01');
      expectSafe(Boolean(initialCookie && !initialCookie.domain.startsWith('.')), 'AUTH_RC02_COOKIE_DOMAIN_01');

      const pageGarcom = await context.newPage();
      const { loginAsGarcom } = await import('./helpers/personas');
      await loginAsGarcom(pageGarcom);
      const secondSession = await safeProfileSession(pageGarcom);
      expect(secondSession.status).toBe(200);
      expectSafe(secondSession.body.user.id !== firstSession.body.user.id, 'AUTH_RC02_USER_ID_DISTINCT_01');

      // The same profile cookie is shared: tab A must observe B's identity after switching in tab B.
      await pageAdmin.reload();
      const sessionFromTabA = await safeProfileSession(pageAdmin);
      expect(sessionFromTabA.status).toBe(200);
      expectSafe(sessionFromTabA.body.session_id === secondSession.body.session_id, 'AUTH_RC02_SHARED_SESSION_01');
      expectSafe(sessionFromTabA.body.user.id === secondSession.body.user.id, 'AUTH_RC02_SHARED_USER_01');

      const browserStorage = await pageAdmin.evaluate(() => ({
        session: Object.keys(sessionStorage), local: Object.keys(localStorage), cookie: document.cookie,
      }));
      expect(browserStorage.session).not.toContain('access_token');
      expect(browserStorage.session).not.toContain('refresh_token');
      expect(browserStorage.local).not.toContain('access_token');
      expect(browserStorage.local).not.toContain('refresh_token');
      expectSafe(!browserStorage.cookie.includes('__Host-pubsystem-session'), 'AUTH_RC02_COOKIE_HIDDEN_01');
      expectSafe(hasNoTokenFields(loginBodies), 'AUTH_RC02_TOKEN_BODY_02');

      // Logout in one tab must revoke the profile cookie and clear the other tab's identity.
      await logout(pageGarcom);
      expectSafe((await profileCookie(context)) === undefined, 'AUTH_RC02_COOKIE_CLEARED_01');
      await expect.poll(async () => (await safeProfileSession(pageAdmin)).status, { timeout: 10_000 }).toBe(401);
      await expect(pageAdmin).toHaveURL(/\/login/, { timeout: 10_000 });
      const clearedTabState = await pageAdmin.evaluate(() => ({
        expectedSession: sessionStorage.getItem('pubsystem.profile_session_id'),
        logoutPending: localStorage.getItem('pubsystem.profile_logout_pending'),
        logoutSession: localStorage.getItem('pubsystem.profile_logout_session_id'),
      }));
      expect(clearedTabState).toEqual({ expectedSession: null, logoutPending: null, logoutSession: null });
      if (webSocketCount > 0) await expect.poll(() => webSocketCloseCount, { timeout: 10_000 }).toBeGreaterThan(0);
    } finally {
      await context.close();
    }
  });

  test('BrowserContexts ADMIN e SUPER_ADMIN isolam cookie, token, CSRF, refresh e logout', async ({ browser }: { browser: Browser }) => {
    test.skip(!process.env.E2E_SUPERADMIN_EMAIL || !process.env.E2E_SUPERADMIN_PASSWORD, 'Pulado: credenciais de SUPER_ADMIN não definidas');
    const contextAdmin = await browser.newContext();
    const contextSuperAdmin = await browser.newContext();
    const pageAdmin = await contextAdmin.newPage();
    const pageSuperAdmin = await contextSuperAdmin.newPage();
    const loginBodies: unknown[] = [];
    for (const page of [pageAdmin, pageSuperAdmin]) {
      page.on('response', async (response) => {
        if (new URL(response.url()).pathname === '/api/auth/login') loginBodies.push(await response.json().catch(() => null));
      });
    }
    try {
      await loginAsAdmin(pageAdmin);
      await loginAsSuperAdmin(pageSuperAdmin);
      const [adminSession, superAdminSession] = await Promise.all([
        safeProfileSession(pageAdmin), safeProfileSession(pageSuperAdmin),
      ]);
      expect(adminSession.status).toBe(200);
      expect(superAdminSession.status).toBe(200);
      expect(adminSession.body.user.cargo).toBe('ADMIN');
      expect(superAdminSession.body.user.cargo).toBe('SUPER_ADMIN');
      expectSafe(adminSession.body.session_id !== superAdminSession.body.session_id, 'AUTH_RC02_CONTEXT_SESSION_DISTINCT_01');
      expectSafe(!Object.prototype.hasOwnProperty.call(adminSession.body, 'access_token'), 'AUTH_RC02_TOKEN_FIELD_03');
      expectSafe(!Object.prototype.hasOwnProperty.call(adminSession.body, 'refresh_token'), 'AUTH_RC02_TOKEN_FIELD_04');
      const adminCookie = await profileCookie(contextAdmin);
      const superAdminCookie = await profileCookie(contextSuperAdmin);
      expectSafe(Boolean(adminCookie && adminCookie.httpOnly && adminCookie.secure && adminCookie.sameSite === 'Lax' && adminCookie.path === '/'), 'AUTH_RC02_COOKIE_FLAGS_02');
      expectSafe(Boolean(superAdminCookie && superAdminCookie.httpOnly && superAdminCookie.secure && superAdminCookie.sameSite === 'Lax' && superAdminCookie.path === '/'), 'AUTH_RC02_COOKIE_FLAGS_03');
      expectSafe(Boolean(adminCookie?.value), 'AUTH_RC02_COOKIE_PRESENT_01');
      expectSafe(Boolean(superAdminCookie?.value), 'AUTH_RC02_COOKIE_PRESENT_02');
      expectSafe(adminCookie?.value !== superAdminCookie?.value, 'AUTH_RC02_COOKIE_DISTINCT_01');
      expectSafe(hasNoTokenFields(loginBodies), 'AUTH_RC02_TOKEN_BODY_02');

      const storage = await pageAdmin.evaluate(() => ({
        local: Object.keys(localStorage), session: Object.keys(sessionStorage), cookie: document.cookie,
      }));
      expectSafe(!/(?:access_token|refresh_token|__Host-pubsystem-session)/i.test(JSON.stringify(storage)), 'AUTH_RC02_STORAGE_CLEAN_01');

      const csrf = await contextAdmin.request.post(new URL('/api/auth/logout', pageAdmin.url()).toString(), {
        headers: { Origin: 'https://attacker.invalid', 'Content-Type': 'application/json', 'X-Expected-Session-ID': adminSession.body.session_id },
        data: '{}',
      });
      expect(csrf.status()).toBe(403);
      expect((await safeProfileSession(pageAdmin)).status).toBe(200);

      const refresh = await pageAdmin.evaluate(async (sid) => {
        const response = await fetch('/api/auth/refresh', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Expected-Session-ID': sid }, body: '{}',
        });
        const body = await response.json();
        return { status: response.status, body };
      }, adminSession.body.session_id);
      expect(refresh.status).toBe(201);
      expectSafe(refresh.body.session_id === adminSession.body.session_id, 'AUTH_RC02_REFRESH_SESSION_01');
      expectSafe(hasNoTokenFields(refresh.body), 'AUTH_RC02_TOKEN_BODY_03');
      expect((await safeProfileSession(pageSuperAdmin)).body.user.cargo).toBe('SUPER_ADMIN');

      const logout = await pageAdmin.evaluate(async (sid) => (await fetch('/api/auth/logout', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Expected-Session-ID': sid }, body: '{}',
      })).status, adminSession.body.session_id);
      expect(logout).toBe(201);
      expectSafe((await profileCookie(contextAdmin)) === undefined, 'AUTH_RC02_COOKIE_CLEARED_02');
      expect((await safeProfileSession(pageAdmin)).status).toBe(401);
      expect((await safeProfileSession(pageSuperAdmin)).body.user.cargo).toBe('SUPER_ADMIN');
    } finally {
      await contextAdmin.close();
      await contextSuperAdmin.close();
    }
  });

  test('BrowserContexts independentes preservam refresh e logout seletivos', async ({ browser }: { browser: Browser }) => {
    test.skip(!process.env.E2E_GARCOM_EMAIL || !process.env.E2E_GARCOM_PASSWORD, 'Pulado: credenciais de Garçom não definidas');
    const contextAdmin = await browser.newContext();
    const contextGarcom = await browser.newContext();
    const pageAdmin = await contextAdmin.newPage();
    const pageGarcom = await contextGarcom.newPage();
    try {
      await loginAsAdmin(pageAdmin);
      await loginAsGarcom(pageGarcom);

      const sessionAdmin = await safeProfileSession(pageAdmin);
      const sessionGarcom = await safeProfileSession(pageGarcom);
      expect(sessionAdmin.status).toBe(200);
      expect(sessionGarcom.status).toBe(200);
      expectSafe(sessionAdmin.body.user.id !== sessionGarcom.body.user.id, 'AUTH_RC02_USER_ID_DISTINCT_02');
      expectSafe(sessionAdmin.body.session_id !== sessionGarcom.body.session_id, 'AUTH_RC02_CONTEXT_SESSION_DISTINCT_02');

      const cookieAdmin = await profileCookie(contextAdmin);
      const cookieGarcom = await profileCookie(contextGarcom);
      expectSafe(Boolean(cookieAdmin && cookieAdmin.httpOnly && cookieAdmin.secure && cookieAdmin.sameSite === 'Lax' && cookieAdmin.path === '/'), 'AUTH_RC02_COOKIE_FLAGS_04');
      expectSafe(Boolean(cookieGarcom && cookieGarcom.httpOnly && cookieGarcom.secure && cookieGarcom.sameSite === 'Lax' && cookieGarcom.path === '/'), 'AUTH_RC02_COOKIE_FLAGS_05');
      expectSafe(Boolean(cookieAdmin?.value), 'AUTH_RC02_COOKIE_PRESENT_03');
      expectSafe(cookieAdmin?.value !== cookieGarcom?.value, 'AUTH_RC02_COOKIE_DISTINCT_02');

      const refreshAdmin = await pageAdmin.evaluate(async (sid) => {
        const response = await fetch('/api/auth/refresh', {
          method: 'POST', credentials: 'same-origin', headers: {
            'Content-Type': 'application/json', 'X-Expected-Session-ID': sid,
          }, body: '{}',
        });
        return { status: response.status, body: await response.json() };
      }, sessionAdmin.body.session_id);
      expect(refreshAdmin.status).toBe(201);
      expectSafe(refreshAdmin.body.session_id === sessionAdmin.body.session_id, 'AUTH_RC02_REFRESH_SESSION_02');
      expectSafe(hasNoTokenFields(refreshAdmin.body), 'AUTH_RC02_TOKEN_BODY_04');

      const sessionAdminAfterRefresh = await safeProfileSession(pageAdmin);
      const sessionGarcomAfterRefresh = await safeProfileSession(pageGarcom);
      expectSafe(sessionAdminAfterRefresh.body.user.id === sessionAdmin.body.user.id, 'AUTH_RC02_USER_STABLE_01');
      expectSafe(sessionGarcomAfterRefresh.body.user.id === sessionGarcom.body.user.id, 'AUTH_RC02_USER_STABLE_02');
      expectSafe((await profileCookie(contextAdmin))?.value === cookieAdmin?.value, 'AUTH_RC02_COOKIE_STABLE_01');
      expectSafe((await profileCookie(contextGarcom))?.value === cookieGarcom?.value, 'AUTH_RC02_COOKIE_STABLE_02');

      const logoutAdmin = await pageAdmin.evaluate(async (sid) => (await fetch('/api/auth/logout', {
        method: 'POST', credentials: 'same-origin', headers: {
          'Content-Type': 'application/json', 'X-Expected-Session-ID': sid,
        }, body: '{}',
      })).status, sessionAdmin.body.session_id);
      expect(logoutAdmin).toBe(201);
      expectSafe((await profileCookie(contextAdmin)) === undefined, 'AUTH_RC02_COOKIE_CLEARED_02');
      expect((await safeProfileSession(pageAdmin)).status).toBe(401);

      const sessionGarcomAfterLogout = await safeProfileSession(pageGarcom);
      expect(sessionGarcomAfterLogout.status).toBe(200);
      expectSafe(sessionGarcomAfterLogout.body.session_id === sessionGarcom.body.session_id, 'AUTH_RC02_SESSION_RETAINED_01');
      expectSafe(sessionGarcomAfterLogout.body.user.id === sessionGarcom.body.user.id, 'AUTH_RC02_USER_RETAINED_01');
      expectSafe((await profileCookie(contextGarcom))?.value === cookieGarcom?.value, 'AUTH_RC02_COOKIE_STABLE_02');
    } finally {
      await contextAdmin.close();
      await contextGarcom.close();
    }
  });

  test('GET ADMIN em voo falha fechado após troca de perfil e invalida a aba antiga', async ({ browser }: { browser: Browser }) => {
    const switchToGarcom = Boolean(process.env.E2E_GARCOM_EMAIL && process.env.E2E_GARCOM_PASSWORD);
    test.skip(
      switchToGarcom ? false : !process.env.E2E_SUPERADMIN_EMAIL || !process.env.E2E_SUPERADMIN_PASSWORD,
      'Pulado: credenciais sintéticas para troca de perfil não definidas',
    );
    const context = await browser.newContext();
    const pageAdmin = await context.newPage();
    const pageSuperAdmin = await context.newPage();
    let newSessionId: string | null = null;
    let adminPageLoadCount = 0;
    const socketTickets: Array<{ sid: string; status: number }> = [];
    let webSocketCount = 0;
    let webSocketCloseCount = 0;
    pageAdmin.on('load', () => { adminPageLoadCount += 1; });
    pageAdmin.on('websocket', (socket) => {
      webSocketCount += 1;
      socket.on('close', () => { webSocketCloseCount += 1; });
    });
    pageAdmin.on('response', (response) => {
      if (new URL(response.url()).pathname === '/api/auth/socket-ticket') {
        socketTickets.push({
          sid: response.request().headers()['x-expected-session-id'] ?? '',
          status: response.status(),
        });
      }
    });
    let releaseRequest!: () => void;
    let headersForRelease: Record<string, string> | null = null;
    let resolveCaptured!: (route: Route) => void;
    const captured = new Promise<Route>((resolve) => { resolveCaptured = resolve; });
    const held = new Promise<void>((resolve) => { releaseRequest = resolve; });

    try {
      await loginAsAdmin(pageAdmin);
      const adminSession = await safeProfileSession(pageAdmin);
      expect(adminSession.status).toBe(200);
      const adminCookie = await profileCookie(context);
      expectSafe(Boolean(adminCookie), 'AUTH_RC02_COOKIE_PRESENT_04');
      await expect.poll(() => socketTickets.some(({ sid, status }) => sid === adminSession.body.session_id && status >= 200 && status < 300), { timeout: 10_000 }).toBe(true);
      const loadsBeforeSwitch = adminPageLoadCount;

      // Use a same-origin document without AuthContext so the pending request survives the tab reload.
      const inFlightPage = await context.newPage();
      await inFlightPage.goto('/login');
      await inFlightPage.setContent('<!doctype html><html><body>read-only request probe</body></html>');
      let firstRequest = true;
      await inFlightPage.route('**/api/proxy/funcionarios', async (route) => {
        if (firstRequest) {
          firstRequest = false;
          resolveCaptured(route);
          await held;
          if (!headersForRelease) throw new Error('stale_request_release_headers_missing');
          await route.continue({ headers: headersForRelease });
          return;
        }
        await route.continue();
      });

      const staleRequest = inFlightPage.evaluate(async (sid) => {
        const response = await fetch('/api/proxy/funcionarios', {
          method: 'GET', credentials: 'same-origin', headers: { 'X-Expected-Session-ID': sid },
        });
        return { status: response.status, body: await response.text() };
      }, adminSession.body.session_id);
      const heldRoute = await captured;

      if (switchToGarcom) await loginAsGarcom(pageSuperAdmin);
      else await loginAsSuperAdmin(pageSuperAdmin);
      const nextSession = await safeProfileSession(pageSuperAdmin);
      newSessionId = typeof nextSession.body?.session_id === 'string' ? nextSession.body.session_id : null;
      expect(nextSession.status).toBe(200);
      const nextRole = switchToGarcom ? 'GARCOM' : 'SUPER_ADMIN';
      expect(String(nextSession.body.user.cargo ?? nextSession.body.user.role)).toMatch(
        switchToGarcom ? /gar[cç]om/i : /^SUPER_ADMIN$/,
      );
      expectSafe(Boolean(newSessionId), 'AUTH_RC02_SESSION_PRESENT_01');
      const currentCookie = await profileCookie(context);
      expectSafe(Boolean(currentCookie), 'AUTH_RC02_COOKIE_PRESENT_05');
      expectSafe(currentCookie?.value !== adminCookie?.value, 'AUTH_RC02_COOKIE_ROTATED_01');

      headersForRelease = await heldRoute.request().allHeaders();
      headersForRelease.cookie = `${currentCookie!.name}=${currentCookie!.value}`;
      releaseRequest();
      const staleResult = await staleRequest;
      expect(staleResult.status).toBe(409);
      expectSafe(!staleResult.body.includes(adminSession.body.user.id), 'AUTH_RC02_STALE_ID_HIDDEN_01');
      expectSafe(hasNoTokenFields(staleResult.body), 'AUTH_RC02_TOKEN_BODY_06');

      await expect.poll(() => adminPageLoadCount, { timeout: 10_000 }).toBeGreaterThan(loadsBeforeSwitch);
      await expect.poll(() => socketTickets.some(({ sid, status }) => sid === nextSession.body.session_id && status >= 200 && status < 300), { timeout: 10_000 }).toBe(true);
      const synchronizedStorage = await pageAdmin.evaluate(() => ({
        sessionId: sessionStorage.getItem('pubsystem.profile_session_id'),
        localKeys: Object.keys(localStorage),
        cookie: document.cookie,
      }));
      expectSafe(synchronizedStorage.sessionId === nextSession.body.session_id, 'AUTH_RC02_TAB_SESSION_SYNC_01');
      expectSafe(!/(?:access_token|refresh_token|__Host-pubsystem-session)/i.test(JSON.stringify(synchronizedStorage)), 'AUTH_RC02_STORAGE_CLEAN_02');
      if (webSocketCount > 0) await expect.poll(() => webSocketCloseCount, { timeout: 10_000 }).toBeGreaterThan(0);
      await expect.poll(async () => {
        const synchronized = await safeProfileSession(pageAdmin);
        return synchronized.status === 200
          && synchronized.body.session_id === nextSession.body.session_id
          && String(synchronized.body.user.cargo ?? synchronized.body.user.role).toUpperCase() === nextRole;
      }, { timeout: 10_000 }).toBe(true);
    } finally {
      releaseRequest();
      if (newSessionId) {
        await pageSuperAdmin.evaluate(async (sid) => (await fetch('/api/auth/logout', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Expected-Session-ID': sid }, body: '{}',
        })).status, newSessionId).catch(() => undefined);
      }
      await context.close();
    }
  });

  test('aba Admin antiga não usa SID antigo nem ganha privilégios após troca para GARÇOM', async ({ browser }: { browser: Browser }) => {
    test.skip(!process.env.E2E_GARCOM_EMAIL || !process.env.E2E_GARCOM_PASSWORD, 'Pulado: credenciais de Garçom não definidas');
    const context = await browser.newContext();
    const pageAdmin = await context.newPage();
    const pageGarcom = await context.newPage();
    let adminPageLoadCount = 0;
    pageAdmin.on('load', () => { adminPageLoadCount += 1; });
    try {
      await loginAsAdmin(pageAdmin);
      const adminSession = await safeProfileSession(pageAdmin);
      expect(adminSession.status).toBe(200);
      const loadsBeforeIdentitySwitch = adminPageLoadCount;

      await loginAsGarcom(pageGarcom);
      const garcomSession = await safeProfileSession(pageGarcom);
      expect(garcomSession.status).toBe(200);
      expectSafe(garcomSession.body.user.id !== adminSession.body.user.id, 'AUTH_RC02_USER_ID_DISTINCT_03');
      expect(String(garcomSession.body.user.cargo ?? garcomSession.body.user.role)).toMatch(/gar[cç]om/i);

      await expect.poll(() => adminPageLoadCount, { timeout: 10_000 }).toBeGreaterThan(loadsBeforeIdentitySwitch);
      await expect.poll(async () => {
        const synchronized = await safeProfileSession(pageAdmin);
        return synchronized.status === 200
          && synchronized.body.session_id === garcomSession.body.session_id
          && synchronized.body.user.id === garcomSession.body.user.id;
      }, { timeout: 10_000 }).toBe(true);

      // Explicitly replay A's stale identity hint with the shared profile cookie now holding B.
      const staleAdminRequest = await pageAdmin.evaluate(async (sid) => {
        const response = await fetch('/api/proxy/funcionarios', {
          method: 'GET', credentials: 'same-origin', headers: { 'X-Expected-Session-ID': sid },
        });
        return { status: response.status, body: await response.text() };
      }, adminSession.body.session_id);
      expect(staleAdminRequest.status).toBe(409);
      expectSafe(!staleAdminRequest.body.includes(adminSession.body.user.id), 'AUTH_RC02_STALE_ID_HIDDEN_02');

      const synchronizedSession = await safeProfileSession(pageAdmin);
      expect(synchronizedSession.status).toBe(200);
      expectSafe(synchronizedSession.body.session_id === garcomSession.body.session_id, 'AUTH_RC02_TAB_SESSION_SYNC_02');
      expectSafe(synchronizedSession.body.user.id === garcomSession.body.user.id, 'AUTH_RC02_TAB_USER_SYNC_02');
      expect(String(synchronizedSession.body.user.cargo ?? synchronizedSession.body.user.role)).toMatch(/gar[cç]om/i);

      // GET /funcionarios is ADMIN/SUPER_ADMIN/GERENTE-only. With B's confirmed hint it must be denied as GARÇOM.
      const adminOnlyRequest = await pageAdmin.evaluate(async (sid) => (await fetch('/api/proxy/funcionarios', {
        method: 'GET', credentials: 'same-origin', headers: { 'X-Expected-Session-ID': sid },
      })).status, garcomSession.body.session_id);
      expect(adminOnlyRequest).toBe(403);
    } finally {
      await context.close();
    }
  });

  test('logout-all revoga os dois contextos do mesmo usuário e preserva outro tenant', async ({ browser }: { browser: Browser }) => {
    test.skip(
      !process.env.E2E_OTHER_TENANT_EMAIL || !process.env.E2E_OTHER_TENANT_PASSWORD || !process.env.E2E_OTHER_TENANT_SLUG,
      'Pulado: credenciais sintéticas de outro tenant não definidas',
    );

    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const otherContext = await browser.newContext();
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const otherPage = await otherContext.newPage();
    try {
      await loginAsAdmin(pageA);
      await loginAsAdmin(pageB);
      await otherPage.goto(`/t/${process.env.E2E_OTHER_TENANT_SLUG}/login`);
      await otherPage.getByLabel(/e-?mail/i).fill(process.env.E2E_OTHER_TENANT_EMAIL!);
      await otherPage.getByLabel('Senha', { exact: true }).fill(process.env.E2E_OTHER_TENANT_PASSWORD!);
      await otherPage.getByRole('button', { name: /acessar|entrar|login/i }).click();
      await expect(otherPage).not.toHaveURL(/\/login/, { timeout: 15_000 });

      const [sessionA, sessionB, otherSession] = await Promise.all([
        safeProfileSession(pageA), safeProfileSession(pageB), safeProfileSession(otherPage),
      ]);
      expect(sessionA.status).toBe(200);
      expect(sessionB.status).toBe(200);
      expect(otherSession.status).toBe(200);
      expectSafe(sessionA.body.user.id === sessionB.body.user.id, 'AUTH_RC02_SAME_PROFILE_USER_01');
      expectSafe(sessionA.body.session_id !== sessionB.body.session_id, 'AUTH_RC02_CONTEXT_SESSION_DISTINCT_03');
      expectSafe(Boolean(sessionA.body.user.tenantId ?? sessionA.body.user.empresaId), 'AUTH_RC02_TENANT_PRESENT_01');
      expectSafe(otherSession.body.user.id !== sessionA.body.user.id, 'AUTH_RC02_OTHER_USER_DISTINCT_01');
      expectSafe(Boolean(otherSession.body.user.tenantId ?? otherSession.body.user.empresaId), 'AUTH_RC02_TENANT_PRESENT_02');
      expectSafe((otherSession.body.user.tenantId ?? otherSession.body.user.empresaId) !== (sessionA.body.user.tenantId ?? sessionA.body.user.empresaId), 'AUTH_RC02_TENANT_DISTINCT_01');

      const logoutAll = await pageA.evaluate(async (sid) => {
        const response = await fetch('/api/proxy/auth/logout-all', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Expected-Session-ID': sid }, body: '{}',
        });
        return { status: response.status, body: await response.json() };
      }, sessionA.body.session_id);
      expect(logoutAll.status).toBe(201);
      expectSafe(hasNoTokenFields(logoutAll.body), 'AUTH_RC02_TOKEN_BODY_05');
      expectSafe((await profileCookie(contextA)) === undefined, 'AUTH_RC02_COOKIE_CLEARED_03');

      expect((await safeProfileSession(pageA)).status).toBe(401);
      expect((await safeProfileSession(pageB)).status).toBe(401);
      const otherSessionAfterLogout = await safeProfileSession(otherPage);
      expect(otherSessionAfterLogout.status).toBe(200);
      expectSafe(otherSessionAfterLogout.body.session_id === otherSession.body.session_id, 'AUTH_RC02_OTHER_SESSION_RETAINED_01');
      expectSafe(otherSessionAfterLogout.body.user.id === otherSession.body.user.id, 'AUTH_RC02_OTHER_USER_RETAINED_01');
      expectSafe(Boolean((await profileCookie(otherContext))?.value), 'AUTH_RC02_OTHER_COOKIE_PRESENT_01');
    } finally {
      await contextA.close();
      await contextB.close();
      await otherContext.close();
    }
  });
});
