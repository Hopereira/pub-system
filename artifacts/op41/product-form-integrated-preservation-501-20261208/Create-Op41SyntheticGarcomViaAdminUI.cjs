'use strict';
const path = require('path');
const { chromium } = require(path.join(process.env.PLAYWRIGHT_NODE_MODULES || '', 'playwright'));
const origin = 'https://localhost:3450';
const evidenceDir = process.env.OP41_EVIDENCE_DIR;
const backendPort = process.env.OP41_LAB_BACKEND_HOST_PORT;
const slug = process.env.E2E_TENANT_SLUG;
const financial = /(?:payment|pagamento|billing|faturamento|preapproval|subscription|assinatura|webhook|checkout)/i;
async function main() {
  const result = { loginStatus: null, funcionariosPage: false, createStatus: null, employeeCreated: false, employeePosts: 0, externalRequestsBlocked: 0, providerRequestsBlocked: 0, financialRequestsBlocked: 0, unexpectedMutationsBlocked: 0, consoleErrors: 0, pageErrors: 0, tlsValidationDisabled: false, screenshots: [] };
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: false });
    await context.route('**/*', async (route) => {
      const request = route.request(); const url = new URL(request.url()); const method = request.method().toUpperCase();
      if (url.hostname === 'mercadopago.com' || url.hostname.endsWith('.mercadopago.com') || url.hostname === 'mercadolibre.com' || url.hostname.endsWith('.mercadolibre.com')) { result.providerRequestsBlocked++; return route.abort('blockedbyclient'); }
      if (financial.test(url.pathname)) { result.financialRequestsBlocked++; return route.abort('blockedbyclient'); }
      const localTenantLookup = method === 'GET' && ['http://localhost:' + backendPort, 'http://127.0.0.1:' + backendPort].includes(url.origin) && url.pathname === '/registro/tenant/' + slug;
      if (localTenantLookup) return route.continue();
      if (url.origin !== origin) { result.externalRequestsBlocked++; return route.abort('blockedbyclient'); }
      if (['POST','PUT','PATCH','DELETE'].includes(method)) {
        const login = method === 'POST' && url.pathname === '/api/auth/login';
        const employee = method === 'POST' && url.pathname === '/api/proxy/funcionarios';
        if (employee) result.employeePosts++;
        if (!login && !employee) { result.unexpectedMutationsBlocked++; return route.abort('blockedbyclient'); }
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') result.consoleErrors++; });
    page.on('pageerror', () => { result.pageErrors++; });
    page.on('response', (response) => { const url = new URL(response.url()); if (url.origin === origin && url.pathname === '/api/auth/login' && response.request().method() === 'POST') result.loginStatus = response.status(); if (url.origin === origin && url.pathname === '/api/proxy/funcionarios' && response.request().method() === 'POST') result.createStatus = response.status(); });
    await page.goto(`${origin}/t/${encodeURIComponent(slug)}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel(/e-?mail/i).fill(process.env.E2E_ADMIN_EMAIL);
    await page.getByRole('textbox', { name: /^senha$/i }).fill(process.env.E2E_ADMIN_PASSWORD);
    const loginResponse = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST');
    await page.getByRole('button', { name: /acessar|entrar|login/i }).click();
    if ((await loginResponse).status() !== 201) throw new Error('admin_login_not_201');
    await page.waitForURL(/\/dashboard/, { timeout: 15000 });
    await page.goto(`${origin}/dashboard/admin/funcionarios`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Gestão de Funcionários' }).waitFor({ state: 'visible', timeout: 15000 });
    result.funcionariosPage = true;
    const add = page.getByRole('button', { name: 'Adicionar Novo' });
    await add.waitFor({ state: 'visible', timeout: 10000 });
    if (!(await add.isEnabled())) throw new Error('employee_add_disabled');
    await add.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('heading', { name: 'Adicionar Novo Funcionário' }).waitFor({ state: 'visible' });
    await dialog.getByLabel('Nome').fill(process.env.GARCOM_NAME);
    await dialog.getByLabel('E-mail').fill(process.env.GARCOM_EMAIL);
    await dialog.getByLabel('Senha').fill(process.env.GARCOM_PASSWORD);
    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Garçom' }).click();
    const createResponse = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/proxy/funcionarios' && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Salvar' }).click();
    const response = await createResponse;
    result.createStatus = response.status();
    if (!response.ok() || result.employeePosts !== 1) throw new Error('employee_create_not_exactly_once');
    await page.getByText(process.env.GARCOM_NAME, { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    result.employeeCreated = true;
    await page.screenshot({ path: path.join(evidenceDir, 'garcom-fixture-admin-desktop.png'), fullPage: true });
    result.screenshots.push('garcom-fixture-admin-desktop.png');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(evidenceDir, 'garcom-fixture-admin-mobile.png'), fullPage: true });
    result.screenshots.push('garcom-fixture-admin-mobile.png');
    await context.close();
    process.stdout.write(JSON.stringify({ ...result, success: true, credentialsPrinted: false }) + '\n');
  } catch (error) {
    const kind = String(error && error.name || 'Error').replace(/[^A-Za-z0-9_]/g, '').slice(0, 32);
    process.stdout.write(JSON.stringify({ ...result, success: false, failureStage: kind, credentialsPrinted: false }) + '\n');
    process.exitCode = 1;
  } finally { await browser.close(); }
}
main();
