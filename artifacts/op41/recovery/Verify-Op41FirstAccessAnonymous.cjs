'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
let currentPhase = 'startup';

function readStdin() {
  return new Promise((resolve, reject) => {
    let raw = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (part) => { raw += part; });
    process.stdin.on('end', () => { try { resolve(JSON.parse(raw)); } catch { reject(new Error('INVALID_INPUT')); } });
    process.stdin.on('error', () => reject(new Error('INPUT_READ_FAILED')));
  });
}

function validateBaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('INVALID_LOCAL_URL'); }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !/^\d+$/.test(url.port) ||
      url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('INVALID_LOCAL_URL');
  return url.origin;
}

function sanitizePath(pathname) {
  return pathname.split('/').map((segment) => {
    let decoded = segment;
    try { decoded = decodeURIComponent(segment); } catch { /* retain opaque segment */ }
    if (/^[^/]+@[^/]+\.[^/]+$/.test(decoded)) return ':email';
    if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(decoded) || /^[0-9a-f]{16,}$/i.test(decoded) || /^\d+$/.test(decoded)) return ':id';
    return segment;
  }).join('/');
}

function safeReason(raw) {
  const value = String(raw || '').trim().toUpperCase();
  return /^(?:NET::)?ERR_[A-Z_]+$/.test(value) ? value : 'REQUEST_FAILED [DETAILS OMITTED]';
}

function safeConsoleMessage(raw) {
  const lower = String(raw || '').trim().toLowerCase();
  if (/failed to load resource/.test(lower)) {
    const status = /status of (\d{3})/.exec(lower)?.[1];
    const code = /net::(err_[a-z_]+)/.exec(lower)?.[1]?.toUpperCase();
    if (status) return { name: 'ConsoleError', category: 'resource_http_error', template: `Failed to load resource: HTTP ${status}` };
    if (code) return { name: 'ConsoleError', category: `resource_${code.toLowerCase()}`, template: `Failed to load resource: net::${code}` };
    return { name: 'ConsoleError', category: 'resource_load_failure', template: 'Failed to load resource' };
  }
  if (/failed to fetch/.test(lower)) return { name: 'TypeError', category: 'network_failure', template: 'TypeError: Failed to fetch [URL redacted]' };
  if (/networkerror/.test(lower)) return { name: 'NetworkError', category: 'network_failure', template: 'NetworkError while attempting to fetch resource' };
  if (/hydration|text content does not match|hydrating/.test(lower)) return { name: 'ReactError', category: 'react_hydration', template: 'React hydration error' };
  if (/websocket|socket\.io/.test(lower)) return { name: 'WebSocketError', category: 'websocket_failure', template: 'WebSocket console error' };
  const name = /^(?:uncaught\s+)?([a-z][a-z0-9_]*error)\s*:/i.exec(String(raw || '').trim())?.[1] || 'ConsoleError';
  return { name, category: 'unclassified', template: 'unclassified_console_error' };
}

async function checkPlan(browser, baseUrl, plan, evidenceDirectory) {
  currentPhase = `${plan}:create_context`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const evidence = { plan, requests: [], failedRequests: [], consoleErrors: [], pageErrors: [], httpErrors: [] };
  page.on('request', (request) => {
    const url = new URL(request.url());
    evidence.requests.push({ method: request.method(), path: sanitizePath(url.pathname) });
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      const url = new URL(response.url());
      evidence.httpErrors.push({ method: response.request().method(), status: response.status(), path: sanitizePath(url.pathname) });
    }
  });
  page.on('requestfailed', (request) => {
    const url = new URL(request.url());
    evidence.failedRequests.push({ method: request.method(), path: sanitizePath(url.pathname), reason: safeReason(request.failure()?.errorText) });
  });
  page.on('console', (message) => {
    if (message.type() === 'error') evidence.consoleErrors.push(safeConsoleMessage(message.text()));
  });
  page.on('pageerror', (error) => evidence.pageErrors.push({ name: error.name || 'Error' }));

  currentPhase = `${plan}:open_landing`;
  const landingResponse = await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
  const cta = page.locator(`a[href="/primeiro-acesso?plano=${plan}"]`);
  currentPhase = `${plan}:find_plan_cta`;
  await cta.waitFor({ state: 'visible', timeout: 20000 });
  const ctaText = (await cta.textContent() || '').replace(/\s+/g, ' ').trim();
  const ctaHref = await cta.getAttribute('href');
  currentPhase = `${plan}:follow_plan_cta`;
  await cta.click();
  await page.waitForURL((url) => url.pathname === '/primeiro-acesso' && url.searchParams.get('plano') === plan, { timeout: 15000 });
  currentPhase = `${plan}:registration_title`;
  await page.getByText('Criar Meu Pub', { exact: true }).waitFor({ state: 'visible', timeout: 15000 });
  currentPhase = `${plan}:establishment_heading`;
  await page.getByRole('heading', { name: 'Dados do Estabelecimento', exact: true }).waitFor({ state: 'visible', timeout: 15000 });

  currentPhase = `${plan}:form_fields`;
  const fields = {};
  for (const label of ['Nome do Estabelecimento', 'Nome Completo', 'E-mail', 'Senha', 'Confirmar Senha']) {
    fields[label] = (await page.getByLabel(label, { exact: false }).count()) > 0;
  }
  const beforeValidation = await page.evaluate(() => ({
    path: window.location.pathname,
    plan: new URLSearchParams(window.location.search).get('plano'),
    bodyText: document.body.innerText || '',
  }));
  const trialWordingVisible = /\btrial\b|teste grátis|teste gratuito/i.test(beforeValidation.bodyText);
  const fourteenDayTermVisible = /14\s*[- ]?dias/i.test(beforeValidation.bodyText);
  const initialPlanNameVisible = new RegExp(`\\b${plan}\\b`, 'i').test(beforeValidation.bodyText);

  // This button only validates the current form step. Do not fill fields or submit.
  currentPhase = `${plan}:validate_empty_form`;
  await page.getByRole('button', { name: /Próximo/i }).click();
  const validationMessages = {};
  for (const message of ['Nome do estabelecimento é obrigatório', 'Nome é obrigatório', 'Informe um e-mail para contato.', 'Senha é obrigatória']) {
    validationMessages[message] = await page.getByText(message, { exact: true }).count().then((count) => count > 0);
  }
  currentPhase = `${plan}:screenshot`;
  await page.screenshot({ path: path.join(evidenceDirectory, `primeiro-acesso-${plan}.png`), fullPage: true });

  const noPostRequests = evidence.requests.every((request) => request.method === 'GET');
  const noTenantCreationRequest = evidence.requests.every((request) => !/\/tenants?(?:\/|$)/i.test(request.path));
  const ok = landingResponse?.status() === 200 && beforeValidation.path === '/primeiro-acesso' &&
    beforeValidation.plan === plan && ctaHref === `/primeiro-acesso?plano=${plan}` && ctaText === 'Iniciar teste grátis' &&
    Object.values(fields).every(Boolean) && Object.values(validationMessages).every(Boolean) &&
    noPostRequests && noTenantCreationRequest && evidence.httpErrors.length === 0 &&
    evidence.failedRequests.length === 0 && evidence.consoleErrors.length === 0 && evidence.pageErrors.length === 0;
  await context.close();
  return {
    ok,
    landingStatus: landingResponse?.status() || null,
    ctaText,
    ctaHref,
    registrationPath: beforeValidation.path,
    queryPlan: beforeValidation.plan,
    planVisibleBeforeSelectionStep: initialPlanNameVisible,
    trialWordingVisible,
    fourteenDayTermVisible,
    fields,
    validationMessages,
    noPostRequests,
    noTenantCreationRequest,
    ...evidence,
  };
}

async function run() {
  const input = await readStdin();
  if (input.candidateRevision !== 'a9d3cc50') throw new Error('INVALID_CANDIDATE_REVISION');
  const baseUrl = validateBaseUrl(input.baseUrl);
  const repoRoot = path.resolve(__dirname, '../../..');
  const { chromium } = createRequire(path.join(repoRoot, 'frontend', 'package.json'))('playwright');
  const evidenceDirectory = path.join(__dirname, 'browser-evidence', `first-access-${input.candidateRevision}`);
  fs.mkdirSync(evidenceDirectory, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const result = { candidateRevision: input.candidateRevision, transport: 'http_loopback', plans: [] };
  try {
    result.plans.push(await checkPlan(browser, baseUrl, 'basic', evidenceDirectory));
    result.plans.push(await checkPlan(browser, baseUrl, 'pro', evidenceDirectory));
    currentPhase = 'complete';
    result.ok = result.plans.every((plan) => plan.ok);
    fs.writeFileSync(path.join(evidenceDirectory, 'summary.json'), JSON.stringify(result, null, 2));
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.ok) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

run().catch(() => {
  process.stdout.write(`${JSON.stringify({ ok: false, failure: 'ANONYMOUS_FIRST_ACCESS_CHECK_FAILED', phase: currentPhase })}\n`);
  process.exitCode = 1;
});
