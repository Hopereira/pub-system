'use strict';
const { chromium } = require(require('path').join(process.env.PLAYWRIGHT_NODE_MODULES || '', 'playwright'));
const origin = process.env.PLAYWRIGHT_BASE_URL;
const slug = process.env.E2E_TENANT_SLUG;
const backendPort = process.env.OP41_LAB_BACKEND_HOST_PORT;
async function main() {
  const result = { loginStatus: null, sessionBffStatus: null, dashboardPath: null, adminPagePath: null, loginFormVisible: false, adminHeadingVisible: false, externalRequestsBlocked: 0, mutationRequestsBlocked: 0, consoleErrors: 0, pageErrors: 0, failureStage: null, failureClass: null };
  if (origin !== 'https://localhost:3450') {
    result.failureStage = 'target_origin_guard';
    result.failureClass = 'origin_not_approved';
    process.stdout.write(JSON.stringify(result) + '\n');
    process.exitCode = 1;
    return;
  }
  let stage = 'login_page';
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: false });
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const tenantLookup = request.method() === 'GET' && ['http://localhost:' + backendPort, 'http://127.0.0.1:' + backendPort].includes(url.origin) && url.pathname === '/registro/tenant/' + slug;
      if (tenantLookup) return route.continue();
      if (url.origin !== origin) { result.externalRequestsBlocked++; return route.abort('blockedbyclient'); }
      if (['POST','PUT','PATCH','DELETE'].includes(request.method().toUpperCase()) &&
          !['/api/auth/login','/api/auth/socket-ticket'].includes(url.pathname)) {
        result.mutationRequestsBlocked++; return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.on('console', msg => { if (msg.type() === 'error') result.consoleErrors++; });
    page.on('pageerror', () => { result.pageErrors++; });
    await page.goto(origin + '/t/' + encodeURIComponent(slug) + '/login', { waitUntil: 'domcontentloaded' });
    await page.getByLabel(/e-?mail/i).fill(process.env.E2E_ADMIN_EMAIL);
    await page.getByRole('textbox', { name: /^senha$/i }).fill(process.env.E2E_ADMIN_PASSWORD);
    stage = 'admin_login';
    const loginPromise = page.waitForResponse(r => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST');
    await page.getByRole('button', { name: /acessar|entrar|login/i }).click();
    result.loginStatus = (await loginPromise).status();
    await page.waitForURL(/\/dashboard/, { timeout: 15000 });
    result.dashboardPath = new URL(page.url()).pathname;
    stage = 'bff_session';
    result.sessionBffStatus = await page.evaluate(async () => (await fetch('/api/proxy/auth/sessions')).status);
    stage = 'admin_environments';
    await page.goto(origin + '/dashboard/admin/ambientes', { waitUntil: 'domcontentloaded' });
    result.adminPagePath = new URL(page.url()).pathname;
    await page.waitForTimeout(5000);
    result.loginFormVisible = await page.getByLabel(/e-?mail/i).isVisible().catch(() => false);
    result.adminHeadingVisible = await page.getByRole('heading', { name: 'Gestão de Ambientes' }).isVisible().catch(() => false);
    result.addEnvironmentButtonCount = await page.getByRole('button', { name: 'Adicionar Novo Ambiente' }).count();
    result.alternateAddEnvironmentButtonCount = await page.getByRole('button', { name: /Adicionar.*Ambiente/i }).count();
    result.existingPreparationEnvironmentCount = await page.getByText(/^Cozinha Op41 [a-f0-9]{8}$/i).count();
    if (result.addEnvironmentButtonCount === 1) {
      const addButton = page.getByRole('button', { name: 'Adicionar Novo Ambiente' });
      result.addEnvironmentButtonVisible = await addButton.isVisible().catch(() => false);
      result.addEnvironmentButtonEnabled = await addButton.isEnabled().catch(() => false);
      result.addEnvironmentButtonDisabledAttribute = await addButton.getAttribute('disabled').catch(() => null) !== null;
      result.addEnvironmentButtonAriaDisabled = await addButton.getAttribute('aria-disabled').catch(() => null);
    }    result.success = true;
    await context.close();
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (e) {
    result.failureStage = stage;
    result.failureClass = String(e && e.name || 'Error').replace(/[^A-Za-z0-9_]/g,'').slice(0,32);
    process.stdout.write(JSON.stringify(result) + '\n');
    process.exitCode = 1;
  } finally { await browser.close(); }
}
main();
