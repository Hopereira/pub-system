'use strict';

const { chromium } = require(require('path').join(process.env.PLAYWRIGHT_NODE_MODULES || '', 'playwright'));
const path = require('path');
let stage = 'start';
let currentProgress = null;

const required = (key) => {
  const value = process.env[key];
  if (!value) throw new Error(`missing_${key}`);
  return value;
};

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'https://localhost:3445';
const evidenceDirectory = required('OP41_EVIDENCE_DIR');
const backendPort = required('OP41_LAB_BACKEND_HOST_PORT');
const tenant = required('E2E_TENANT_SLUG');
const runSuffix = required('E2E_RUN_SUFFIX');
const safeSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
if (!safeSlug.test(tenant)) throw new Error('invalid_synthetic_tenant_slug');
if (!/^[a-f0-9]{10}$/.test(runSuffix)) throw new Error('invalid_synthetic_run_suffix');

const tenantLookupPath = `/registro/tenant/${tenant}`;
const allowedPostPaths = [
  /^\/api\/auth\/login$/,
  /^\/api\/auth\/socket-ticket$/,
  /^\/api\/proxy\/ambientes\/?$/i,
  /^\/api\/proxy\/produtos\/?$/i,
  /^\/api\/proxy\/clientes\/?$/i,
  /^\/api\/proxy\/turnos\/check-in$/i,
  /^\/api\/proxy\/pedidos\/?$/i,
];
const financialPath = /(?:payment|pagamento|billing|faturamento|preapproval|subscription|assinatura|webhook|checkout)/i;

function safeRouteFamily(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 't') return '/t/:tenant';
  if (parts[0] !== 'api') return '/other';
  if (parts[1] === 'auth') return '/api/auth';
  if (parts[1] === 'proxy') {
    const resource = parts[2];
    if (['ambientes', 'produtos', 'clientes', 'turnos', 'comandas', 'pedidos'].includes(resource)) return '/api/proxy/' + resource;
    return '/api/proxy/:other';
  }
  return '/api/:other';
}

function syntheticCpf(seed) {
  const digits = seed.replace(/\D/g, '').padStart(9, '0').slice(-9).split('').map(Number);
  const first = digits.reduce((sum, n, i) => sum + n * (10 - i), 0);
  const d1 = (first * 10) % 11 % 10;
  const second = [...digits, d1].reduce((sum, n, i) => sum + n * (11 - i), 0);
  const d2 = (second * 10) % 11 % 10;
  return [...digits, d1, d2].join('');
}

async function main() {
  const result = {
    adminLogin: false,
    adminLoginStatus: null,
    environmentCreated: false,
    environmentReused: false,
    environmentCreateStatus: null,
    productCreated: false,
    productReused: false,
    productCreateStatus: null,
    productPostRequests: 0,
    waiterLogin: false,
    checkinCompleted: false,
    clientCreated: false,
    clientCreateStatus: null,
    orderSubmitted: false,
    successfulOrderPosts: 0,
    orderPostRequests: 0,
    waiterMutationRequests: [],
    providerRequestsBlocked: 0,
    unexpectedMutationsBlocked: 0,
    financialRequestsBlocked: 0,
    externalRequestsBlocked: 0,
    pageErrors: 0,
    consoleErrors: 0,
    blockedMutationPaths: {},
    adminMutationResponses: [],
    waiterMutationResponses: [],
    productValidationMessageCount: 0,
    productFieldFillBeforeEnvironment: null,
    productFieldFillState: null,
    screenshots: [],
    screenshotFailures: [],
    tlsValidationDisabled: false,
  };
  currentProgress = result;
  const captureScreenshot = async (target, fileName, options = {}) => {
    try {
      await target.screenshot({ path: path.join(evidenceDirectory, fileName), ...options });
      result.screenshots.push(fileName);
      return true;
    } catch (error) {
      result.screenshotFailures.push({ file: fileName, class: String(error && error.name || 'Error').replace(/[^A-Za-z0-9_]/g, '').slice(0, 32) });
      return false;
    }
  };
  const guardRequest = async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method().toUpperCase();
    const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    const localUi = url.origin === baseURL;
    const localTenantLookup =
      method === 'GET' &&
      ['http://localhost:' + backendPort, 'http://127.0.0.1:' + backendPort].includes(url.origin) &&
      url.pathname === tenantLookupPath;

    if (url.hostname === 'mercadopago.com' || url.hostname === 'api.mercadopago.com' || url.hostname.endsWith('.mercadopago.com') || url.hostname === 'mercadolibre.com' || url.hostname.endsWith('.mercadolibre.com')) {
      result.providerRequestsBlocked += 1;
      return route.abort('blockedbyclient');
    }
    if (financialPath.test(url.pathname)) {
      result.financialRequestsBlocked += 1;
      return route.abort('blockedbyclient');
    }
    if (localTenantLookup) return route.continue();
    if (!localUi) {
      result.externalRequestsBlocked += 1;
      return route.abort('blockedbyclient');
    }
    if (mutating) {
      if (method === 'POST' && /^\/api\/proxy\/produtos\/?$/i.test(url.pathname)) {
        result.productPostRequests += 1;
        if (result.productPostRequests > 1) { result.unexpectedMutationsBlocked += 1; return route.abort('blockedbyclient'); }
      }
      if (method === 'POST' && /^\/api\/proxy\/pedidos\/?$/i.test(url.pathname)) {
        result.orderPostRequests += 1;
        if (result.orderPostRequests > 1) { result.unexpectedMutationsBlocked += 1; return route.abort('blockedbyclient'); }
      }
      const allowed = method === 'POST' && allowedPostPaths.some((pattern) => pattern.test(url.pathname));
      if (!allowed || financialPath.test(url.pathname)) {
        result.unexpectedMutationsBlocked += 1;
        const normalizedPath = safeRouteFamily(url.pathname);
        const key = `${method} ${normalizedPath}`;
        result.blockedMutationPaths[key] = (result.blockedMutationPaths[key] || 0) + 1;
        return route.abort('blockedbyclient');
      }
    }
    return route.continue();
  };
  if (baseURL !== 'https://localhost:3445') {
    stage = 'target_origin_guard';
    throw new Error('origin_not_approved');
  }
  const browser = await chromium.launch({ headless: true });
  try {
    const adminContext = await browser.newContext({ ignoreHTTPSErrors: false });
    await adminContext.route('**/*', guardRequest);
    const admin = await adminContext.newPage();
    admin.on('pageerror', () => { result.pageErrors += 1; });
    admin.on('console', (message) => { if (message.type() === 'error') result.consoleErrors += 1; });
    admin.on('response', (response) => {
      try {
        const url = new URL(response.url());
        if (url.origin === baseURL && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(response.request().method().toUpperCase())) {
          result.adminMutationResponses.push({ method: response.request().method().toUpperCase(), path: safeRouteFamily(url.pathname), status: response.status() });
        }
      } catch { /* Ignore non-HTTP browser events. */ }
    });
    stage = 'admin_login';
    await admin.goto(`${baseURL}/t/${encodeURIComponent(tenant)}/login`, { waitUntil: 'domcontentloaded' });
    await admin.getByLabel(/e-?mail/i).fill(required('E2E_ADMIN_EMAIL'));
    await admin.getByRole('textbox', { name: /^senha$/i }).fill(required('E2E_ADMIN_PASSWORD'));
    const adminLoginResponse = admin.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST');
    await admin.getByRole('button', { name: /acessar|entrar|login/i }).click();
    const adminLogin = await adminLoginResponse;
    result.adminLoginStatus = adminLogin.status();
    if (!adminLogin.ok()) throw new Error('admin_login_http_failure');
    await admin.waitForURL(/\/dashboard/, { timeout: 15000 });
    result.adminLogin = true;

    const suffix = runSuffix.slice(-8);
    let environmentName = `Cozinha Op41 ${suffix}`;
    stage = 'create_preparation_environment';
    await admin.goto(`${baseURL}/dashboard/admin/ambientes`, { waitUntil: 'domcontentloaded' });
    await admin.getByRole('heading', { name: 'Gestão de Ambientes' }).waitFor({ state: 'visible', timeout: 15000 });
    const existingEnvironmentNames = await admin.getByText(/^Cozinha Op41 [a-f0-9]{8}$/i).allTextContents();
    if (existingEnvironmentNames.length > 1) throw new Error('ambiguous_existing_synthetic_environment');
    if (existingEnvironmentNames.length === 1) {
      environmentName = existingEnvironmentNames[0];
      result.environmentReused = true;
    } else {
      await admin.getByRole('button', { name: 'Adicionar Novo Ambiente' }).click();
      const environmentDialog = admin.getByRole('dialog');
      await environmentDialog.getByLabel('Nome').fill(environmentName);
      const environmentType = environmentDialog.getByRole('combobox', { name: 'Tipo de Ambiente' });
      await environmentType.click();
      await admin.getByRole('option', { name: /Preparo/i }).click();
      if (!/preparo/i.test(await environmentType.innerText())) throw new Error('preparation_environment_not_selected');
      const envPost = admin.waitForResponse((r) => r.request().method() === 'POST' && /ambiente/i.test(new URL(r.url()).pathname));
      await environmentDialog.getByRole('button', { name: 'Salvar' }).click();
      const environmentResponse = await envPost;
      result.environmentCreateStatus = environmentResponse.status();
      if (!environmentResponse.ok()) throw new Error('environment_create_http_failure');
      await admin.getByText(environmentName, { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
      result.environmentCreated = true;
    }

    let productName = `Item Op41 ${suffix}`;
    stage = 'product_page_navigation';
    await admin.goto(`${baseURL}/dashboard/admin/cardapio`, { waitUntil: 'domcontentloaded' });
    await admin.getByRole('heading', { name: 'Gestão de Cardápio' }).waitFor({ state: 'visible', timeout: 15000 });
    const existingProductNames = await admin.getByText(/^Item Op41 [a-f0-9]{8}$/i).allTextContents();
    if (existingProductNames.length > 1) throw new Error('ambiguous_existing_synthetic_product');
    if (existingProductNames.length === 1) {
      productName = existingProductNames[0];
      result.productReused = true;
    } else {
      stage = 'product_add_button';
      const addProductButton = admin.getByRole('button', { name: 'Adicionar Produto' });
      await addProductButton.waitFor({ state: 'visible', timeout: 10000 });
      if (!(await addProductButton.isEnabled())) throw new Error('product_add_disabled');
      await addProductButton.click();
      stage = 'product_dialog';
      const productDialog = admin.getByRole('dialog');
      await productDialog.waitFor({ state: 'visible', timeout: 10000 });
      stage = 'product_form_fields';
      await productDialog.getByLabel('Nome do Produto').fill(productName);
      await productDialog.getByLabel('Descrição').fill('Fixture sintética de homologação Op41.');
      await productDialog.getByLabel('Categoria').fill('Teste Op41');
      await productDialog.getByLabel('Preço (R$)').fill('12.50');
      const nameInput = productDialog.getByLabel('Nome do Produto');
      const categoryInput = productDialog.getByLabel('Categoria');
      const descriptionInput = productDialog.getByLabel('Descrição');
      const priceInput = productDialog.getByLabel('Preço (R$)');
      result.productFieldFillBeforeEnvironment = {
        nameMatches: (await nameInput.inputValue()) === productName,
        categoryMatches: (await categoryInput.inputValue()) === 'Teste Op41',
        descriptionMatches: (await descriptionInput.inputValue()) === 'Fixture sintética de homologação Op41.',
        priceMatches: (await priceInput.inputValue()) === '12.50',
      };
      stage = 'product_environment_select';
      await productDialog.getByRole('combobox', { name: 'Ambiente de Preparo' }).click();
      await admin.getByRole('option', { name: environmentName }).click();
      const environmentSelectText = await productDialog.getByRole('combobox', { name: 'Ambiente de Preparo' }).innerText();
      result.productFieldFillState = {
        nameMatches: (await nameInput.inputValue()) === productName,
        categoryMatches: (await categoryInput.inputValue()) === 'Teste Op41',
        descriptionMatches: (await descriptionInput.inputValue()) === 'Fixture sintética de homologação Op41.',
        priceMatches: (await priceInput.inputValue()) === '12.50',
        environmentSelected: environmentSelectText.includes(environmentName),
      };
      if (Object.values(result.productFieldFillState).some((value) => value !== true)) throw new Error('product_form_values_not_retained');
      await captureScreenshot(productDialog, 'product-form-desktop.png');
      await admin.setViewportSize({ width: 390, height: 844 });
      await captureScreenshot(productDialog, 'product-form-mobile.png');
      await admin.setViewportSize({ width: 1280, height: 720 });
      const productPost = admin.waitForResponse((r) => r.request().method() === 'POST' && /produto/i.test(new URL(r.url()).pathname));
      stage = 'product_form_submit';
      await productDialog.getByRole('button', { name: 'Salvar' }).click();
      stage = 'product_post_response';
      let productResponse;
      try { productResponse = await productPost; }
      catch (error) {
        result.productValidationMessageCount = await productDialog.locator('.text-destructive').count();
        throw error;
      }
      result.productCreateStatus = productResponse.status();
      if (!productResponse.ok()) throw new Error('product_create_http_failure');
      await admin.getByText(productName, { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
      result.productCreated = true;
    }
    await adminContext.close();

    const waiterContext = await browser.newContext({ ignoreHTTPSErrors: false });
    const waiter = await waiterContext.newPage();
    const orderPosts = [];
    await waiterContext.route('**/*', guardRequest);
    waiter.on('pageerror', () => { result.pageErrors += 1; });
    waiter.on('console', (message) => { if (message.type() === 'error') result.consoleErrors += 1; });
    waiter.on('request', (request) => {
      try {
        const url = new URL(request.url());
        if (url.origin === baseURL && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method().toUpperCase())) {
          result.waiterMutationRequests.push({
            method: request.method().toUpperCase(),
            path: safeRouteFamily(url.pathname),
          });
        }
      } catch { /* Ignore non-HTTP browser events. */ }
    });
    waiter.on('response', (response) => {
      try {
        const url = new URL(response.url());
        if (url.origin === baseURL && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(response.request().method().toUpperCase())) {
          result.waiterMutationResponses.push({ method: response.request().method().toUpperCase(), path: safeRouteFamily(url.pathname), status: response.status() });
        }
        if (url.origin === baseURL && response.request().method() === 'POST' && /^\/api\/proxy\/pedidos\/?$/i.test(url.pathname)) {
          orderPosts.push({ status: response.status() });
        }
      } catch { /* Ignore non-HTTP browser events. */ }
    });
    stage = 'waiter_login_and_checkin';
    await waiter.goto(`${baseURL}/t/${encodeURIComponent(tenant)}/login`, { waitUntil: 'domcontentloaded' });
    await waiter.getByLabel(/e-?mail/i).fill(required('E2E_GARCOM_EMAIL'));
    await waiter.getByRole('textbox', { name: /^senha$/i }).fill(required('E2E_GARCOM_PASSWORD'));
    const waiterLoginResponse = waiter.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST');
    await waiter.getByRole('button', { name: /acessar|entrar|login/i }).click();
    if (!(await (await waiterLoginResponse).ok())) throw new Error('waiter_login_http_failure');
    await waiter.waitForURL(/\/garcom/, { timeout: 15000 });
    result.waiterLogin = true;
    stage = 'waiter_checkin';
    const checkinResponsePromise = waiter.waitForResponse((r) => r.request().method() === 'POST' && /\/turnos\/check-in$/i.test(new URL(r.url()).pathname));
    await waiter.getByRole('button', { name: /Fazer Check-in/i }).click();
    const checkinResponse = await checkinResponsePromise;
    result.checkinStatus = checkinResponse.status();
    if (!checkinResponse.ok()) throw new Error('waiter_checkin_http_failure');
    await waiter.getByRole('button', { name: /Fazer Check-out/i }).waitFor({ state: 'visible', timeout: 10000 });
    result.checkinCompleted = true;
    stage = 'waiter_order_page';
    await waiter.goto(`${baseURL}/garcom/novo-pedido`, { waitUntil: 'domcontentloaded' });
    await waiter.getByRole('heading', { name: /^Novo Pedido$/i }).waitFor({ state: 'visible', timeout: 15000 });
    stage = 'client_form_open';
    await waiter.getByRole('button', { name: /Criar Cliente Rápido/i }).click();
    const clientName = `Cliente Op41 ${suffix}`;
    await waiter.getByPlaceholder('Nome do cliente *').fill(clientName);
    await waiter.getByPlaceholder('CPF *').fill(syntheticCpf(`${tenant}${Date.now()}`));
    const clientPost = waiter.waitForResponse((r) => r.request().method() === 'POST' && /cliente/i.test(new URL(r.url()).pathname));
    stage = 'client_form_submit';
    await waiter.getByRole('button', { name: /^Criar$/i }).click();
    stage = 'client_post_response';
    const clientResponse = await clientPost;
    result.clientCreateStatus = clientResponse.status();
    if (!clientResponse.ok()) throw new Error('client_create_http_failure');
    result.clientCreated = true;
    stage = 'order_product_select';
    await waiter.getByText(productName, { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await waiter.getByText(productName, { exact: true }).click();
    const orderButton = waiter.getByRole('button', { name: 'Enviar para Preparo' });
    await orderButton.waitFor({ state: 'visible', timeout: 10000 });
    const orderResponsePromise = waiter.waitForResponse((r) => r.request().method() === 'POST' && /^\/api\/proxy\/pedidos\/?$/i.test(new URL(r.url()).pathname))
      .then((response) => ({ response, error: null }), (error) => ({ response: null, error }));
    await orderButton.click();
    const orderResponseResult = await orderResponsePromise;
    if (orderResponseResult.error) {
      result.orderResponseMatched = false;
      result.orderResponseWaitFailure = {
        name: String(orderResponseResult.error && orderResponseResult.error.name || 'Error').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 32),
      };
      throw new Error('order_response_wait_failed');
    }
    const orderResponse = orderResponseResult.response;
    result.orderResponseMatched = true;
    result.successfulOrderPosts = orderPosts.filter((post) => post.status >= 200 && post.status < 300).length;
    if (!orderResponse.ok()) throw new Error('order_submit_http_failure');
    if (result.orderPostRequests !== 1 || result.successfulOrderPosts !== 1) throw new Error('order_post_not_exactly_once');
    await waiter.getByText(/Pedido enviado para a cozinha!/i).waitFor({ state: 'visible', timeout: 15000 });
    await captureScreenshot(waiter, 'order-confirmation-desktop.png', { fullPage: true });
    await waiter.setViewportSize({ width: 390, height: 844 });
    await captureScreenshot(waiter, 'order-confirmation-mobile.png', { fullPage: true });
    if (result.providerRequestsBlocked !== 0) throw new Error('unexpected_provider_request_blocked');
    if (result.financialRequestsBlocked !== 0) throw new Error('financial_endpoint_requested');
    if (result.externalRequestsBlocked !== 0) throw new Error('external_network_request_blocked');
    if (result.unexpectedMutationsBlocked !== 0) throw new Error('unexpected_mutation_blocked');
    if (result.pageErrors !== 0) throw new Error('browser_page_error');
    if (result.consoleErrors !== 0) throw new Error('browser_console_error');
    result.orderSubmitted = true;
    result.success = true;
    await waiterContext.close();
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  const kind = String(error && error.name || 'Error').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 32);
  process.stdout.write(`${JSON.stringify({ ...(currentProgress || {}), success: false, failureStage: stage, failureClass: kind })}\n`);
  process.stderr.write(`order_flow_failed:${stage}:${kind}\n`);
  process.exitCode = 1;
});
