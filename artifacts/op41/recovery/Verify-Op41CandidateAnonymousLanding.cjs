'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

function readStdin() {
  return new Promise((resolve, reject) => {
    let raw = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (part) => { raw += part; });
    process.stdin.on('end', () => {
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('INVALID_INPUT')); }
    });
    process.stdin.on('error', () => reject(new Error('INPUT_READ_FAILED')));
  });
}

function validateBaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('INVALID_LOCAL_URL'); }
  const allowedTlsLoopback = url.protocol === 'https:' && url.hostname === 'localhost';
  const allowedHttpLoopback = url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if ((!allowedTlsLoopback && !allowedHttpLoopback) || !/^\d+$/.test(url.port) ||
      url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('INVALID_LOCAL_URL');
  }
  return url.origin;
}

function sanitizePath(pathname) {
  return pathname.split('/').map((part) => {
    let decoded = part;
    try { decoded = decodeURIComponent(part); } catch { /* retain opaque path segment */ }
    if (/^op41-auth-(?:b-)?[a-f0-9]{10}$/i.test(decoded)) return ':synthetic-tenant';
    if (/^[^/]+@[^/]+\.[^/]+$/.test(decoded)) return ':email';
    if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(decoded) || /^[0-9a-f]{16,}$/i.test(decoded) || /^\d+$/.test(decoded)) return ':id';
    return part;
  }).join('/');
}

function safeReason(raw) {
  const value = String(raw || '').trim().toUpperCase();
  return /^(?:NET::)?ERR_[A-Z_]+$/.test(value) ? value : 'REQUEST_FAILED [DETAILS OMITTED]';
}

function classifyConsole(raw) {
  const text = String(raw || '').trim().toLowerCase();
  if (/failed to load resource/.test(text)) {
    const status = /status of (\d{3})/.exec(text)?.[1];
    const code = /net::(err_[a-z_]+)/.exec(text)?.[1]?.toUpperCase();
    if (status) return { name: 'ConsoleError', category: 'resource_http_error', message: `Failed to load resource: HTTP ${status}` };
    if (code) return { name: 'ConsoleError', category: `resource_${code.toLowerCase()}`, message: `Failed to load resource: net::${code}` };
    return { name: 'ConsoleError', category: 'resource_load_failure', message: 'Failed to load resource' };
  }
  if (/failed to fetch/.test(text)) return { name: 'TypeError', category: 'network_failure', message: 'TypeError: Failed to fetch [URL redacted]' };
  if (/networkerror/.test(text)) return { name: 'NetworkError', category: 'network_failure', message: 'NetworkError while attempting to fetch resource' };
  if (/hydration|text content does not match|hydrating/.test(text)) return { name: 'ReactError', category: 'react_hydration', message: 'React hydration error' };
  if (/websocket|socket\.io/.test(text)) return { name: 'WebSocketError', category: 'websocket_failure', message: 'WebSocket console error' };
  const name = /^(?:uncaught\s+)?([a-z][a-z0-9_]*error)\s*:/i.exec(String(raw || '').trim())?.[1] || 'ConsoleError';
  return { name, category: 'unclassified', message: 'unclassified_console_error' };
}

function formatCurrency(value) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value));
}

function formatLimit(value) {
  return Number(value) === -1 ? 'Ilimitado' : String(value);
}

function expectedCardText(plan) {
  const limits = plan.limits || {};
  const parts = [];
  if (Number(limits.maxAmbientes) > 0) {
    const count = Number(limits.maxAmbientes);
    parts.push(`${formatLimit(count)} ambiente${count !== 1 ? 's' : ''} de preparo`);
  }
  parts.push(`${formatLimit(limits.maxMesas)} mesas`);
  parts.push(`${formatLimit(limits.maxFuncionarios)} funcionários`);
  const features = Array.isArray(plan.features) ? plan.features : [];
  if (features.includes('relatorios_avancados') || features.includes('analytics')) parts.push('Relatórios avançados');
  else if (features.includes('comandas')) parts.push('Relatórios básicos');
  if (features.includes('suporte_prioritario')) parts.push('Suporte 24/7');
  else if (features.includes('eventos')) parts.push('Suporte prioritário');
  else parts.push('Suporte por email');
  if (features.includes('api_externa')) parts.push('API de integração');
  if (features.includes('white_label')) parts.push('White-label');
  if (features.includes('multi_unidade')) parts.push('Multi-unidades');
  return parts;
}

async function inspectViewport(browser, baseUrl, viewport, screenshotPath, label) {
  const context = await browser.newContext(viewport);
  const page = await context.newPage();
  const evidence = { viewport: label, responses: [], failedRequests: [], consoleErrors: [], pageErrors: [] };
  page.on('response', (response) => {
    const url = new URL(response.url());
    evidence.responses.push({ status: response.status(), method: response.request().method(), path: sanitizePath(url.pathname) });
  });
  page.on('requestfailed', (request) => {
    const url = new URL(request.url());
    evidence.failedRequests.push({ method: request.method(), path: sanitizePath(url.pathname), reason: safeReason(request.failure()?.errorText) });
  });
  page.on('console', (message) => {
    if (message.type() === 'error') evidence.consoleErrors.push(classifyConsole(message.text()));
  });
  page.on('pageerror', (error) => evidence.pageErrors.push({ name: error.name || 'Error' }));
  const catalogResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.origin === baseUrl && url.pathname === '/api/proxy/plans/public' && response.request().method() === 'GET';
  }, { timeout: 20000 });
  const navigation = await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
  const response = await catalogResponse;
  const plans = await response.json();
  await page.getByRole('heading', { level: 1 }).first().waitFor({ state: 'visible', timeout: 15000 });
  for (const plan of plans) {
    await page.getByRole('heading', { name: plan.name, exact: true }).waitFor({ state: 'visible', timeout: 15000 });
  }
  const neutralCopyPresent = await page.getByText('Veja como o Pub System pode apoiar a operação do seu bar.', { exact: true }).count() === 1;
  const guidedSetupPresent = (await page.getByText('Configuração guiada', { exact: false }).count()) === 1;
  let hydrationInteractive = false;
  try {
    await page.getByRole('button', { name: 'Administração', exact: true }).click();
    await page.getByRole('heading', { name: 'QR Code Inteligente', exact: true }).waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: 'Operação', exact: true }).click();
    await page.getByRole('heading', { name: 'Comandas Digitais', exact: true }).waitFor({ state: 'visible', timeout: 5000 });
    hydrationInteractive = true;
  } catch { /* Keep the failed client-hydration proof as a boolean only. */ }
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  await page.waitForFunction(() => window.scrollY === 0, { timeout: 3000 });
  await page.screenshot({ path: screenshotPath, fullPage: true });
  const ui = await page.evaluate(() => {
    const cardFor = (name) => {
      const heading = [...document.querySelectorAll('h3')].find((item) => item.textContent?.trim() === name);
      if (!heading) return null;
      let card = heading;
      while (card && !card.querySelector('a[href*="/primeiro-acesso?plano="]')) card = card.parentElement;
      if (!card) return null;
      const anchor = card.querySelector('a[href*="/primeiro-acesso?plano="]');
      const price = card.querySelector('span.text-4xl');
      return {
        text: card.textContent?.replace(/\s+/g, ' ').trim() || '',
        priceText: price?.textContent?.replace(/\s+/g, ' ').trim() || '',
        cta: anchor?.textContent?.replace(/\s+/g, ' ').trim() || '',
        href: anchor?.getAttribute('href') || null,
      };
    };
    const text = document.body.innerText || '';
    return {
      landingText: text,
      noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth,
      cards: [...document.querySelectorAll('h3')].map((h) => h.textContent?.trim()).filter(Boolean).map((name) => ({ name, ...cardFor(name) })),
    };
  });
  const unsafeMetricsPresent = /\b500\+|\b50k\+|\b99\.9%|\b4\.9\b/i.test(ui.landingText);
  const unsupportedNumericClaimsPresent = /\b\d+\s*(?:minutes?|minutos?|seconds?|segundos?)\b|\b(?:centenas|milhares)\s+de\s+(?:estabelecimentos|clientes|usu[aá]rios|bares)\b|\b\d[\d.,]*\+?\s+(?:estabelecimentos|clientes|usu[aá]rios|bares)\b/i.test(ui.landingText);
  const planResults = plans.map((plan) => {
    const card = ui.cards.find((item) => item.name === plan.name);
    const expectedCta = Number(plan.priceMonthly) > 0 ? 'Iniciar teste grátis' : 'Começar Grátis';
    const expectedHref = `/primeiro-acesso?plano=${String(plan.code).toLowerCase()}`;
    const expectedPrice = Number(plan.priceMonthly) === 0 ? 'Grátis' : formatCurrency(plan.priceMonthly);
    const normalize = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
    const requiredText = [plan.description, ...expectedCardText(plan)].filter((value) => value !== null && value !== undefined && String(value).trim() !== '');
    const missingDisplayFields = card
      ? requiredText.filter((value) => !normalize(card.text).includes(normalize(value))).map((value) => String(value))
      : requiredText.map((value) => String(value));
    return {
      code: plan.code,
      priceMonthly: Number(plan.priceMonthly),
      limits: plan.limits,
      cardVisible: Boolean(card),
      apiDescriptionPresent: typeof plan.description === 'string' && plan.description.length > 0,
      expectedDisplayPrice: expectedPrice,
      renderedPrice: card?.priceText || null,
      priceMatches: Boolean(card && normalize(card.priceText) === normalize(expectedPrice)),
      missingDisplayFields,
      displayedCatalogValuesMatch: Boolean(card && missingDisplayFields.length === 0),
      ctaMatches: Boolean(card && card.cta === expectedCta && card.href === expectedHref),
    };
  });
  const httpErrors = evidence.responses.filter((item) => item.status >= 400);
  const ok = navigation?.status() === 200 && response.status() === 200 && !unsafeMetricsPresent && !unsupportedNumericClaimsPresent &&
    neutralCopyPresent && guidedSetupPresent && hydrationInteractive && ui.noHorizontalOverflow && httpErrors.length === 0 &&
    planResults.length > 0 && planResults.every((item) => item.cardVisible && item.priceMatches && item.displayedCatalogValuesMatch && item.ctaMatches) &&
    evidence.pageErrors.length === 0 && evidence.consoleErrors.length === 0 && evidence.failedRequests.length === 0;
  await context.close();
  return {
    ok,
    status: navigation?.status() || null,
    catalogStatus: response.status(),
    unsafeMetricsPresent,
    unsupportedNumericClaimsPresent,
    neutralCopyPresent,
    guidedSetupPresent,
    hydrationInteractive,
    noHorizontalOverflow: ui.noHorizontalOverflow,
    httpErrors,
    plans: planResults,
    ...evidence,
  };
}

async function run() {
  const input = await readStdin();
  const baseUrl = validateBaseUrl(input.baseUrl);
  if (typeof input.candidateRevision !== 'string' || !/^[a-f0-9]{8}$/i.test(input.candidateRevision)) {
    throw new Error('INVALID_CANDIDATE_REVISION');
  }
  const repoRoot = path.resolve(__dirname, '../../..');
  const { chromium } = createRequire(path.join(repoRoot, 'frontend', 'package.json'))('playwright');
  const evidenceDirectory = path.join(__dirname, 'browser-evidence', `final-${input.candidateRevision.toLowerCase()}`);
  fs.mkdirSync(evidenceDirectory, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const result = {
    candidateRevision: input.candidateRevision.toLowerCase(),
    transport: baseUrl.startsWith('https:') ? 'https_tls_validated' : 'http_loopback',
    desktop: null,
    mobile: null,
  };
  try {
    result.desktop = await inspectViewport(browser, baseUrl, { viewport: { width: 1440, height: 1000 } }, path.join(evidenceDirectory, 'anonymous-landing-desktop.png'), 'desktop');
    result.mobile = await inspectViewport(browser, baseUrl, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, path.join(evidenceDirectory, 'anonymous-landing-mobile.png'), 'mobile');
    result.ok = result.desktop.ok && result.mobile.ok;
    fs.writeFileSync(path.join(evidenceDirectory, 'anonymous-landing-summary.json'), JSON.stringify(result, null, 2));
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.ok) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

run().catch(() => {
  process.stdout.write('{"ok":false,"failure":"ANONYMOUS_LANDING_CHECK_FAILED"}\n');
  process.exitCode = 1;
});
