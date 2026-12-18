'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

function readKeyValueFile(filePath) {
  const result = Object.create(null);
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (match) result[match[1]] = match[2];
  }
  return result;
}

function requiredFile(directory, name) {
  const filePath = path.join(directory, name);
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('PROTECTED_INPUT_INVALID');
  return filePath;
}

async function loginAndCheckBff(page, baseUrl, route, email, password, state) {
  const loginUrl = new URL(route, baseUrl);
  const loginPage = await page.goto(loginUrl.toString(), { waitUntil: 'domcontentloaded' });
  state.loginGetStatus = loginPage ? loginPage.status() : null;
  state.tlsValidated = new URL(page.url()).protocol === 'https:';
  if (state.loginGetStatus !== 200 || new URL(page.url()).origin !== new URL(baseUrl).origin) {
    throw new Error('LOGIN_PAGE_CHECK_FAILED');
  }
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  const loginResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === new URL(baseUrl).origin && url.pathname === '/api/auth/login';
  }, { timeout: 30000 });
  await page.getByRole('button', { name: /Acessar/i }).click();
  const loginResponse = await loginResponsePromise;
  state.loginStatus = loginResponse.status();
  if (state.loginStatus !== 201) throw new Error('BROWSER_LOGIN_FAILED');

  const bffStatus = await page.evaluate(async () => {
    const response = await fetch('/api/proxy/auth/sessions', { credentials: 'same-origin' });
    return response.status;
  });
  state.bffStatus = bffStatus;
  if (bffStatus !== 200) throw new Error('BFF_SESSION_CHECK_FAILED');
}

async function run() {
  const secretDirectory = process.argv[2];
  if (!secretDirectory) throw new Error('PROTECTED_DIRECTORY_ARGUMENT_REQUIRED');
  const directoryStat = fs.lstatSync(secretDirectory);
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) throw new Error('PROTECTED_DIRECTORY_INVALID');

  const backendEnv = readKeyValueFile(requiredFile(secretDirectory, 'backend.env'));
  const credentials = readKeyValueFile(requiredFile(secretDirectory, 'credentials.txt'));
  const admin = readKeyValueFile(requiredFile(secretDirectory, 'tenant-admin-api.txt'));
  const baseUrl = backendEnv.FRONTEND_URL;
  const origin = new URL(baseUrl);
  if (origin.protocol !== 'https:' || origin.hostname !== 'localhost' || origin.username || origin.password || origin.search || origin.hash) {
    throw new Error('PROTECTED_FRONTEND_ORIGIN_INVALID');
  }
  for (const key of ['SUPER_ADMIN_EMAIL', 'SUPER_ADMIN_PASSWORD']) {
    if (!credentials[key]) throw new Error('SUPER_ADMIN_CREDENTIALS_MISSING');
  }
  for (const key of ['ADMIN_EMAIL', 'ADMIN_PASSWORD', 'TENANT_SLUG']) {
    if (!admin[key]) throw new Error('TENANT_ADMIN_CREDENTIALS_MISSING');
  }

  const repoRoot = path.resolve(__dirname, '../../..');
  let chromium;
  try {
    ({ chromium } = createRequire(path.join(repoRoot, 'frontend', 'package.json'))('playwright'));
  } catch {
    throw new Error('PLAYWRIGHT_MODULE_UNAVAILABLE');
  }

  const result = {
    origin: origin.origin,
    chromiumTlsValidated: false,
    loginGetStatus: null,
    superAdminLoginStatus: null,
    superAdminBffStatus: null,
    adminLoginStatus: null,
    adminBffStatus: null,
    paymentsStatus: null,
    paymentsHeadingVisible: false,
    plansStatus: null,
    plansHeadingVisible: false,
    planTruth: {
      status: null,
      planCode: 'BASIC',
      basicMonthlyPrice: null,
      basicActiveCount: null,
      activePlanCount: null,
      ok: false,
    },
    pageErrorCount: 0,
    ok: false,
  };
  const browser = await chromium.launch({ headless: true });
  try {
    const superContext = await browser.newContext();
    const superPage = await superContext.newPage();
    superPage.on('pageerror', () => { result.pageErrorCount += 1; });
    const superState = {};
    await loginAndCheckBff(superPage, baseUrl, '/login', credentials.SUPER_ADMIN_EMAIL, credentials.SUPER_ADMIN_PASSWORD, superState);
    result.loginGetStatus = superState.loginGetStatus;
    result.chromiumTlsValidated = superState.tlsValidated;
    result.superAdminLoginStatus = superState.loginStatus;
    result.superAdminBffStatus = superState.bffStatus;

    result.planTruth = await superPage.evaluate(async () => {
      const response = await fetch('/api/proxy/plans?includeInactive=false', { credentials: 'same-origin' });
      const plans = await response.json();
      if (!Array.isArray(plans)) {
        return { status: response.status, planCode: 'BASIC', basicMonthlyPrice: null, basicActiveCount: 0, activePlanCount: 0, ok: false };
      }
      const activePlans = plans.filter(plan => plan && plan.isActive === true);
      const activeBasic = activePlans.filter(plan => plan.code === 'BASIC');
      const basicMonthlyPrice = activeBasic.length === 1 ? Number(activeBasic[0].priceMonthly) : null;
      return {
        status: response.status,
        planCode: 'BASIC',
        basicMonthlyPrice,
        basicActiveCount: activeBasic.length,
        activePlanCount: activePlans.length,
        ok: response.status === 200 && activePlans.length === 4 && activeBasic.length === 1 && basicMonthlyPrice === 59,
      };
    });
    if (!result.planTruth.ok) throw new Error('AUTHENTICATED_PLAN_SOURCE_CHECK_FAILED');

    const payments = await superPage.goto(new URL('/super-admin/pagamentos', baseUrl).toString(), { waitUntil: 'domcontentloaded' });
    result.paymentsStatus = payments ? payments.status() : null;
    result.paymentsHeadingVisible = await superPage.getByRole('heading', { name: 'Pagamentos SaaS', exact: true }).waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false);
    const plans = await superPage.goto(new URL('/super-admin/planos', baseUrl).toString(), { waitUntil: 'domcontentloaded' });
    result.plansStatus = plans ? plans.status() : null;
    result.plansHeadingVisible = await superPage.getByRole('heading', { name: 'Planos e Faturamento', exact: true }).waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false);
    await superContext.close();

    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    adminPage.on('pageerror', () => { result.pageErrorCount += 1; });
    const adminState = {};
    await loginAndCheckBff(adminPage, baseUrl, `/t/${encodeURIComponent(admin.TENANT_SLUG)}/login`, admin.ADMIN_EMAIL, admin.ADMIN_PASSWORD, adminState);
    result.adminLoginStatus = adminState.loginStatus;
    result.adminBffStatus = adminState.bffStatus;
    result.chromiumTlsValidated = result.chromiumTlsValidated && adminState.tlsValidated;
    await adminContext.close();

    result.ok = result.chromiumTlsValidated
      && result.loginGetStatus === 200
      && result.superAdminLoginStatus === 201 && result.superAdminBffStatus === 200
      && result.adminLoginStatus === 201 && result.adminBffStatus === 200
      && result.planTruth.ok
      && result.paymentsStatus === 200 && result.paymentsHeadingVisible
      && result.plansStatus === 200 && result.plansHeadingVisible
      && result.pageErrorCount === 0;
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.ok) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

run().catch(() => {
  process.stdout.write('{"ok":false,"failure":"PROTECTED_BROWSER_SMOKE_FAILED"}\n');
  process.exitCode = 1;
});
