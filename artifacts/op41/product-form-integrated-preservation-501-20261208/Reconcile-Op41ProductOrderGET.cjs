'use strict';
const path = require('path');
const { chromium } = require(path.join(process.env.PLAYWRIGHT_NODE_MODULES || '', 'playwright'));
const origin = 'https://localhost:3450';
function records(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.data)) return payload.data;
  if (payload && Array.isArray(payload.items)) return payload.items;
  return [];
}
async function main() {
  const result = { loginStatus: null, bffStatus: null, getOnly: true, tlsValidationDisabled: false, externalRequestsBlocked: 0, nonLoginMutationsBlocked: 0, resources: {} };
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: false });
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
    const loginPromise = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST');
    await page.getByRole('button', { name: /acessar|entrar|login/i }).click();
    result.loginStatus = (await loginPromise).status();
    await page.waitForURL(/\/dashboard/, { timeout: 15000 });
    result.bffStatus = await page.evaluate(async () => (await fetch('/api/proxy/auth/sessions')).status);
    result.resources = await page.evaluate(async () => {
      const names = ['ambientes','produtos','clientes','pedidos','comandas'];
      const shape = (payload) => Array.isArray(payload) ? payload : (Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload?.items) ? payload.items : []));
      const markerCounts = (array) => ({
        op41Products: array.filter((x) => /^Item Op41 [a-f0-9]{8}$/i.test(String(x?.nome || x?.name || ''))).length,
        op41Clients: array.filter((x) => /^Cliente Op41 [a-f0-9]{8}$/i.test(String(x?.nome || x?.name || ''))).length,
        containsOp41Product: array.filter((x) => { try { return JSON.stringify(x).includes('Item Op41 '); } catch { return false; } }).length,
      });
      const output = {};
      for (const name of names) {
        try {
          const response = await fetch('/api/proxy/' + name, { method: 'GET', cache: 'no-store' });
          const payload = await response.json().catch(() => null);
          const rows = shape(payload);
          output[name] = { status: response.status, count: rows.length, ...markerCounts(rows) };
        } catch { output[name] = { status: null, count: null, requestFailed: true }; }
      }
      return output;
    });
    process.stdout.write(JSON.stringify({ ...result, success: true }) + '\n');
    await context.close();
  } catch (error) {
    process.stdout.write(JSON.stringify({ ...result, success: false, failureClass: String(error && error.name || 'Error').replace(/[^A-Za-z0-9_]/g,'').slice(0,32) }) + '\n');
    process.exitCode = 1;
  } finally { await browser.close(); }
}
main();
