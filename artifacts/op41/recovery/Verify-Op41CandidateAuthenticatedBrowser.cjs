'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

function readStdin() {
  return new Promise((resolve, reject) => {
    let input = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { input += chunk; });
    process.stdin.on('end', () => {
      try { resolve(JSON.parse(input)); } catch { reject(new Error('INVALID_INPUT')); }
    });
    process.stdin.on('error', () => reject(new Error('INPUT_READ_FAILED')));
  });
}

function classifyConsoleMessage(raw, phase) {
  const text = String(raw || '').trim();
  const lower = text.toLowerCase();
  let category = 'unclassified';
  let errorName = /^(?:uncaught\s+)?([a-z][a-z0-9_]*error)\s*:/i.exec(text)?.[1] || 'ConsoleError';
  let messageTemplate = 'unclassified_console_error';
  if (phase === 'superadmin-denial' && /403|forbidden|acesso negado|não autorizado/.test(lower)) {
    category = 'expected_authorization_denial';
    messageTemplate = 'authorization_denied_while_checking_ADMIN_restriction';
  } else if (/failed to load resource/.test(lower)) {
    const status = /status of (\d{3})/.exec(lower)?.[1];
    const netError = /net::(err_[a-z_]+)/.exec(lower)?.[1]?.toUpperCase();
    if (/favicon/.test(lower) && (status === '404' || netError === 'ERR_ABORTED')) {
      category = 'favicon_resource_missing';
      messageTemplate = 'Failed to load resource: favicon';
    } else if (status) {
      category = 'resource_http_error';
      messageTemplate = `Failed to load resource: HTTP ${status}`;
    } else if (netError) {
      category = `resource_${netError.toLowerCase()}`;
      messageTemplate = `Failed to load resource: net::${netError}`;
    } else {
      category = 'resource_load_failure';
      messageTemplate = 'Failed to load resource';
    }
  } else if (/failed to fetch/.test(lower)) {
    category = 'network_failure';
    errorName = 'TypeError';
    messageTemplate = 'TypeError: Failed to fetch [URL redacted]';
  } else if (/networkerror/.test(lower)) {
    category = 'network_failure';
    errorName = 'NetworkError';
    messageTemplate = 'NetworkError while attempting to fetch resource';
  } else if (/hydration|text content does not match|hydrating/.test(lower)) {
    category = 'react_hydration';
    errorName = 'ReactError';
    messageTemplate = 'React hydration error';
  } else if (/websocket|socket\.io/.test(lower)) {
    category = 'websocket_failure';
    errorName = 'WebSocketError';
    messageTemplate = 'WebSocket console error';
  } else if (/unchecked runtime\.lasterror/.test(lower)) {
    category = 'browser_extension_runtime_error';
    errorName = 'RuntimeError';
    messageTemplate = 'Unchecked runtime.lastError [details omitted]';
  } else if (/resizeobserver loop/.test(lower)) {
    category = 'browser_layout_warning';
    errorName = 'ResizeObserverError';
    messageTemplate = 'ResizeObserver loop limit exceeded';
  } else if (/cannot read properties of (?:undefined|null)|is not a function/.test(lower)) {
    category = 'javascript_runtime_error';
    messageTemplate = `${errorName}: ${lower.includes('cannot read properties') ? 'Cannot read properties of undefined/null [property omitted]' : 'is not a function [identifier omitted]'}`;
  }
  // Only fixed templates are retained. Never serialize arbitrary console text, which
  // could contain response data, user content, credentials, URLs, or identifiers.
  return { errorName, category, messageTemplate };
}

function sanitizeRequestPath(pathname) {
  return pathname.split('/').map((segment) => {
    let decoded = segment;
    try { decoded = decodeURIComponent(segment); } catch { /* keep opaque segment */ }
    if (/^op41-auth-(?:b-)?[a-f0-9]{10}$/i.test(decoded)) return ':synthetic-tenant';
    if (/^[^/]+@[^/]+\.[^/]+$/.test(decoded)) return ':email';
    if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(decoded)) return ':id';
    if (/^[0-9a-f]{16,}$/i.test(decoded) || /^\d+$/.test(decoded)) return ':id';
    return segment;
  }).join('/');
}

function safeRequestFailureReason(raw) {
  const reason = String(raw || '').trim().toUpperCase();
  const known = /^(?:NET::)?ERR_[A-Z_]+$/.exec(reason);
  return known ? known[0] : 'REQUEST_FAILED [DETAILS OMITTED]';
}

function observe(page, result, label) {
  page.__browserCheckPhase = 'authenticated-routes';
  page.on('pageerror', (error) => { result.pageErrors.push({ page: label, name: error.name }); });
  page.on('console', (message) => {
    if (message.type() === 'error') {
      const classified = classifyConsoleMessage(message.text(), page.__browserCheckPhase);
      result.consoleErrors.push({ page: label, type: message.type(), ...classified });
    }
  });
  page.on('response', (response) => {
    const url = new URL(response.url());
    const safePath = sanitizeRequestPath(url.pathname);
    result.network.push({ page: label, status: response.status(), method: response.request().method(), path: safePath });
  });
  page.on('requestfailed', (request) => {
    const url = new URL(request.url());
    result.failedRequests.push({
      page: label,
      method: request.method(),
      path: sanitizeRequestPath(url.pathname),
      reason: safeRequestFailureReason(request.failure()?.errorText),
    });
  });
}

async function login(page, baseUrl, loginPath, email, password) {
  const response = await page.goto(new URL(loginPath, baseUrl).toString(), { waitUntil: 'domcontentloaded' });
  if (!response || response.status() !== 200 || new URL(page.url()).origin !== new URL(baseUrl).origin) {
    throw new Error('LOGIN_PAGE_FAILED');
  }
  const loginResponsePromise = page.waitForResponse((candidate) => {
    const url = new URL(candidate.url());
    return url.origin === new URL(baseUrl).origin && url.pathname === '/api/auth/login' && candidate.request().method() === 'POST';
  }, { timeout: 30000 });
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: /Acessar/i }).click();
  const loginResponse = await loginResponsePromise;
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15000 });
  let userRole = null;
  try {
    const body = await loginResponse.json();
    userRole = typeof body?.user?.cargo === 'string' ? body.user.cargo : null;
  } catch { /* Do not expose authentication response contents. */ }
  const bff = await page.evaluate(async () => {
    const response = await fetch('/api/proxy/auth/sessions', { credentials: 'same-origin' });
    return { status: response.status };
  });
  return { loginStatus: loginResponse.status(), userRole, postLoginPath: new URL(page.url()).pathname, bffStatus: bff.status };
}

async function run() {
  const input = await readStdin();
  let base;
  try { base = new URL(input.baseUrl); } catch { throw new Error('INVALID_LOCAL_BROWSER_INPUT'); }
  if (base.protocol !== 'https:' || base.hostname !== 'localhost' || !/^\d+$/.test(base.port) || base.pathname !== '/' || base.search || base.hash || base.username || base.password) {
    throw new Error('INVALID_LOCAL_BROWSER_INPUT');
  }
  const baseUrl = base.origin;
  const validAdmin = (admin) => admin && admin.email && admin.password &&
    /^[a-z0-9-]+$/.test(admin.slug) && /^[0-9a-f-]{36}$/i.test(admin.tenantId) &&
    ['FREE', 'BASIC'].includes(admin.expectedPlan);
  if (!input.superAdminEmail || !input.superAdminPassword ||
      !Array.isArray(input.admins) || ![0, 2].includes(input.admins.length) ||
      input.admins.some((admin) => !validAdmin(admin))) {
    throw new Error('INVALID_LOCAL_BROWSER_INPUT');
  }
  if (input.admins.length === 2 && (input.admins[0].tenantId === input.admins[1].tenantId || input.admins[0].slug === input.admins[1].slug)) {
    throw new Error('SYNTHETIC_TENANTS_MUST_BE_DISTINCT');
  }
  const repoRoot = path.resolve(__dirname, '../../..');
  const { chromium } = createRequire(path.join(repoRoot, 'frontend', 'package.json'))('playwright');
  const evidenceDirectory = path.join(__dirname, 'browser-evidence');
  fs.mkdirSync(evidenceDirectory, { recursive: true });
  const result = {
    tlsValidated: true,
    roles: {},
    routes: {},
    desktop: {},
    mobile: {},
    tenantIsolation: {},
    billingState: {},
    criticalConsoleErrors: [],
    pageErrors: [],
    consoleErrors: [],
    failedRequests: [],
    network: [],
  };
  const browser = await chromium.launch({ headless: true });
  try {
    const superContext = await browser.newContext();
    const superPage = await superContext.newPage();
    observe(superPage, result, 'SUPER_ADMIN');
    result.roles.superAdmin = await login(superPage, baseUrl, '/login', input.superAdminEmail, input.superAdminPassword);
    const catalog = await superPage.evaluate(async () => {
      const response = await fetch('/api/proxy/plans?includeInactive=false', { credentials: 'same-origin' });
      const body = await response.json();
      const plans = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : [];
      return {
        status: response.status,
        plans: plans.map((plan) => ({
          code: plan.code,
          priceMonthly: Number(plan.priceMonthly),
          priceYearly: Number(plan.priceYearly),
          maxMesas: plan.limits?.maxMesas,
          maxFuncionarios: plan.limits?.maxFuncionarios,
        })),
      };
    });
    result.planCatalog = catalog;
    result.planCatalog = catalog;
    for (const [route, heading, key] of [
      ['/super-admin/pagamentos', 'Pagamentos SaaS', 'payments'],
      ['/super-admin/planos', 'Planos e Faturamento', 'plans'],
    ]) {
      const response = await superPage.goto(new URL(route, baseUrl).toString(), { waitUntil: 'domcontentloaded' });
      const headingVisible = await superPage.getByRole('heading', { name: heading, exact: true })
        .waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false);
      result.desktop[key] = { status: response ? response.status() : null, finalPath: new URL(superPage.url()).pathname, headingVisible };
      if (key === 'plans' && headingVisible) await superPage.screenshot({ path: path.join(evidenceDirectory, 'authenticated-superadmin-planos-desktop.png'), fullPage: true });
    }
    await superContext.close();

    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const mobilePage = await mobileContext.newPage();
    observe(mobilePage, result, 'SUPER_ADMIN_MOBILE');
    result.roles.superAdminMobile = await login(mobilePage, baseUrl, '/login', input.superAdminEmail, input.superAdminPassword);
    for (const [route, heading, key] of [
      ['/super-admin/pagamentos', 'Pagamentos SaaS', 'payments'],
      ['/super-admin/planos', 'Planos e Faturamento', 'plans'],
    ]) {
      const response = await mobilePage.goto(new URL(route, baseUrl).toString(), { waitUntil: 'domcontentloaded' });
      const headingVisible = await mobilePage.getByRole('heading', { name: heading, exact: true })
        .waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false);
      result.mobile[key] = { status: response ? response.status() : null, finalPath: new URL(mobilePage.url()).pathname, headingVisible };
      if (key === 'plans' && headingVisible) await mobilePage.screenshot({ path: path.join(evidenceDirectory, 'authenticated-superadmin-planos-mobile.png'), fullPage: true });
    }
    await mobileContext.close();

    for (let index = 0; index < input.admins.length; index += 1) {
      const admin = input.admins[index];
      const key = index === 0 ? 'tenantA' : 'tenantB';
      const otherAdmin = input.admins[1 - index];
      const label = index === 0 ? 'ADMIN_A' : 'ADMIN_B';
      const adminContext = await browser.newContext();
      const adminPage = await adminContext.newPage();
      observe(adminPage, result, label);
      result.roles[key] = await login(adminPage, baseUrl, `/t/${encodeURIComponent(admin.slug)}/login`, admin.email, admin.password);

      const planState = await adminPage.evaluate(async ({ tenantId, ownTenantId }) => {
        const response = await fetch('/api/proxy/plan/features', {
          credentials: 'same-origin', headers: { 'x-tenant-id': tenantId },
        });
        const body = await response.json().catch(() => null);
        return { status: response.status, tenantIdMatchesAuthenticatedContext: body?.tenantId === ownTenantId, plan: body?.plano ?? null };
      }, { tenantId: otherAdmin.tenantId, ownTenantId: admin.tenantId });
      result.tenantIsolation[key] = {
        status: planState.status,
        returnedAuthenticatedTenant: planState.tenantIdMatchesAuthenticatedContext,
        returnedPlan: planState.plan,
        expectedAuthenticatedPlan: admin.expectedPlan,
        planRemainedBoundToAuthenticatedTenant: planState.plan === admin.expectedPlan,
      };
      const subscriptionState = await adminPage.evaluate(async ({ tenantId }) => {
        const response = await fetch('/api/proxy/payments/subscription', {
          credentials: 'same-origin', headers: { 'x-tenant-id': tenantId },
        });
        const body = await response.json().catch(() => null);
        return { status: response.status, hasActiveSubscription: Boolean(body) };
      }, { tenantId: otherAdmin.tenantId });
      result.billingState[key] = subscriptionState;

      adminPage.__browserCheckPhase = 'superadmin-denial';
      const deniedResponse = await adminPage.goto(new URL('/super-admin/pagamentos', baseUrl).toString(), { waitUntil: 'domcontentloaded' });
      await adminPage.waitForTimeout(1000);
      const finalAdminPath = new URL(adminPage.url()).pathname;
      const deniedMarker = await adminPage.getByText(/acesso negado|forbidden|403|não autorizado/i).count().then((count) => count > 0);
      result.routes[`${key}DeniedFromSuperAdmin`] = {
        responseStatus: deniedResponse ? deniedResponse.status() : null,
        finalPath: finalAdminPath,
        denied: finalAdminPath !== '/super-admin/pagamentos' || deniedMarker,
        deniedMarker,
      };
      await adminContext.close();
    }

    result.billingState.distinctFixtureAvailable = Object.values(result.billingState)
      .filter((entry) => typeof entry === 'object').some((entry) => entry.hasActiveSubscription);
    result.billingState.limit = input.admins.length === 0
      ? 'No existing ADMIN fixture was supplied; tenant isolation and billing state were not exercised.'
      : result.billingState.distinctFixtureAvailable
        ? null : 'Both synthetic tenants have no active subscription, so there is no distinct billing record to compare.';
    const harmlessConsoleCategories = new Set(['favicon_resource_missing', 'expected_authorization_denial', 'resource_err_aborted']);
    result.criticalConsoleErrors = result.consoleErrors.filter((entry) => !harmlessConsoleCategories.has(entry.category));

    result.ok = result.roles.superAdmin.userRole === 'SUPER_ADMIN' && result.roles.superAdmin.loginStatus === 201 && result.roles.superAdmin.bffStatus === 200 &&
      result.roles.superAdminMobile.userRole === 'SUPER_ADMIN' && result.roles.superAdminMobile.loginStatus === 201 && result.roles.superAdminMobile.bffStatus === 200 &&
      input.admins.every((admin, index) => {
        const key = index === 0 ? 'tenantA' : 'tenantB';
        const role = result.roles[key];
        return role.userRole === 'ADMIN' && role.loginStatus === 201 && role.bffStatus === 200 &&
          result.tenantIsolation[key].status === 200 && result.tenantIsolation[key].returnedAuthenticatedTenant &&
          result.tenantIsolation[key].planRemainedBoundToAuthenticatedTenant &&
          result.billingState[key].status === 200 && result.routes[`${key}DeniedFromSuperAdmin`].denied;
      }) &&
      ['payments', 'plans'].every((key) => result.desktop[key]?.status === 200 && result.desktop[key]?.headingVisible && result.mobile[key]?.status === 200 && result.mobile[key]?.headingVisible) &&
      result.pageErrors.length === 0 && result.criticalConsoleErrors.length === 0;
    fs.writeFileSync(path.join(evidenceDirectory, 'authenticated-browser-summary.json'), JSON.stringify(result, null, 2));
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.ok) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

run().catch(() => {
  process.stdout.write('{"ok":false,"failure":"AUTHENTICATED_BROWSER_CHECK_FAILED"}\n');
  process.exitCode = 1;
});
