'use strict';
const path = require('path');
const { chromium } = require(path.join(process.env.PLAYWRIGHT_NODE_MODULES || '', 'playwright'));
const origin = 'https://localhost:3450';
async function main() {
  const result = { viewportWidth: 390, clientWidth: null, documentScrollWidth: null, bodyScrollWidth: null, addButton: null, overflowingElements: [], externalRequestsBlocked: 0, nonLoginMutationsBlocked: 0, tlsValidationDisabled: false };
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: false, viewport: { width: 390, height: 844 } });
    await context.route('**/*', async (route) => {
      const request = route.request(); const url = new URL(request.url()); const method = request.method().toUpperCase();
      const localTenantLookup = method === 'GET' && ['http://localhost:' + process.env.OP41_LAB_BACKEND_HOST_PORT, 'http://127.0.0.1:' + process.env.OP41_LAB_BACKEND_HOST_PORT].includes(url.origin) && url.pathname === '/registro/tenant/' + process.env.E2E_TENANT_SLUG;
      if (localTenantLookup) return route.continue();
      if (url.origin !== origin) { result.externalRequestsBlocked++; return route.abort('blockedbyclient'); }
      if (['POST','PUT','PATCH','DELETE'].includes(method) && !(method === 'POST' && url.pathname === '/api/auth/login')) { result.nonLoginMutationsBlocked++; return route.abort('blockedbyclient'); }
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(`${origin}/t/${encodeURIComponent(process.env.E2E_TENANT_SLUG)}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel(/e-?mail/i).fill(process.env.E2E_ADMIN_EMAIL);
    await page.getByRole('textbox', { name: /^senha$/i }).fill(process.env.E2E_ADMIN_PASSWORD);
    const login = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST');
    await page.getByRole('button', { name: /acessar|entrar|login/i }).click();
    if ((await login).status() !== 201) throw new Error('admin_login_not_201');
    await page.waitForURL(/\/dashboard/, { timeout: 15000 });
    await page.goto(`${origin}/dashboard/admin/funcionarios`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Gestão de Funcionários' }).waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);
    const measured = await page.evaluate(() => {
      const button = document.querySelector('[data-help-id="admin-funcionarios-new"]');
      const rect = button?.getBoundingClientRect();
      const overflow = [...document.querySelectorAll('body *')].map((el) => ({ el, rect: el.getBoundingClientRect() })).filter(({ el, rect }) => rect.width > 0 && rect.height > 0 && rect.right > window.innerWidth + 1 && getComputedStyle(el).display !== 'none').slice(-8).map(({ el, rect }) => ({ tag: el.tagName.toLowerCase(), helpId: el.getAttribute('data-help-id'), className: String(el.className || '').slice(0, 80), right: Math.round(rect.right), width: Math.round(rect.width) }));
      return { innerWidth: window.innerWidth, clientWidth: document.documentElement.clientWidth, documentScrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, button: rect ? { left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), visibleRightWithinViewport: rect.right <= window.innerWidth } : null, overflow };
    });
    Object.assign(result, measured);
    process.stdout.write(JSON.stringify({ ...result, success: true }) + '\n');
    await context.close();
  } catch (error) {
    process.stdout.write(JSON.stringify({ ...result, success: false, failureClass: String(error && error.name || 'Error').replace(/[^A-Za-z0-9_]/g,'').slice(0,32) }) + '\n');
    process.exitCode = 1;
  } finally { await browser.close(); }
}
main();
