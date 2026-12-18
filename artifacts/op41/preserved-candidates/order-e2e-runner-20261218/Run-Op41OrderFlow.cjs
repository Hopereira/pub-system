'use strict';

const { createHash } = require('crypto');
const { chromium } = require(require('path').join(process.env.PLAYWRIGHT_NODE_MODULES || '', 'playwright'));
let stage = 'start';
let currentProgress = null;

const required = (key) => {
  const value = process.env[key];
  if (!value) throw new Error(`missing_${key}`);
  return value;
};

const configuredBaseURL = new URL(process.env.PLAYWRIGHT_BASE_URL || 'https://localhost:3443');
if (configuredBaseURL.protocol !== 'https:' || configuredBaseURL.hostname !== 'localhost' || configuredBaseURL.port !== '3443' || configuredBaseURL.username || configuredBaseURL.password || configuredBaseURL.search || configuredBaseURL.hash) {
  throw new Error('invalid_local_https_candidate_origin');
}
const baseURL = configuredBaseURL.origin;
const backendPort = required('OP41_LAB_BACKEND_HOST_PORT');
const tenant = required('E2E_TENANT_SLUG');
const tenantId = required('E2E_TENANT_ID');
const runSuffix = required('E2E_RUN_SUFFIX');
const safeSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
if (!/^\d{1,5}$/.test(backendPort) || Number(backendPort) < 1 || Number(backendPort) > 65535) throw new Error('invalid_local_backend_port');
if (!safeSlug.test(tenant)) throw new Error('invalid_synthetic_tenant_slug');
if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(tenantId)) throw new Error('invalid_synthetic_tenant_id');
if (!/^[a-f0-9]{10}$/.test(runSuffix)) throw new Error('invalid_synthetic_run_suffix');

const tenantLookupPath = `/registro/tenant/${tenant}`;
const waiterOrderPath = '/api/proxy/pedidos/garcom';
const waiterOrderObserverTimeoutMs = 65000;
const allowedPostPaths = [
  /^\/api\/auth\/login$/,
  /^\/api\/auth\/logout$/,
  /^\/api\/auth\/socket-ticket$/,
  /^\/api\/proxy\/ambientes(?:\/|$)/i,
  /^\/api\/proxy\/produtos(?:\/|$)/i,
  /^\/api\/proxy\/clientes(?:\/|$)/i,
  /^\/api\/proxy\/turnos\/check-in$/i,
  /^\/api\/proxy\/comandas(?:\/|$)/i,
  /^\/api\/proxy\/pedidos\/garcom$/i,
];
const financialPath = /(?:payment|pagamento|billing|faturamento|preapproval|subscription|assinatura|webhook|checkout)/i;

function toMinorUnits(value) {
  const numeric = typeof value === 'number' || typeof value === 'string' ? Number(value) : Number.NaN;
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return Math.round((numeric + Number.EPSILON) * 100);
}

function isSessionId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

async function logoutContext(context, knownSessionId) {
  if (!context) return { status: null, confirmed: false };
  let sessionId = knownSessionId;
  try {
    if (!isSessionId(sessionId)) {
      const sessionResponse = await context.request.get(`${baseURL}/api/auth/session`, { timeout: 8000 });
      if (!sessionResponse.ok()) return { status: sessionResponse.status(), confirmed: false };
      sessionId = (await sessionResponse.json())?.session_id;
    }
    if (!isSessionId(sessionId)) return { status: null, confirmed: false };
    const response = await context.request.post(`${baseURL}/api/auth/logout`, {
      data: {},
      headers: { Origin: baseURL, 'X-Expected-Session-ID': sessionId },
      timeout: 8000,
    });
    return { status: response.status(), confirmed: response.ok() };
  } catch {
    return { status: null, confirmed: false };
  }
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
    waiterLogin: false,
    checkinCompleted: false,
    clientCreated: false,
    clientCreateStatus: null,
    tenantIdentityVerified: false,
    tenantLookupStatus: null,
    orderSubmitted: false,
    successfulOrderPosts: 0,
    orderPostRequests: 0,
    duplicateOrderPostsBlocked: 0,
    orderResponseStatus: null,
    orderIdSha256: null,
    orderStatus: null,
    orderAmountMinor: null,
    orderTenantMatchesExpected: false,
    orderGetStatus: null,
    orderGetSameId: false,
    orderGetSameTenant: false,
    orderGetSameStatus: false,
    orderGetSameAmount: false,
    adminLogoutStatus: null,
    adminLogoutConfirmed: false,
    waiterLogoutStatus: null,
    waiterLogoutConfirmed: false,
    providerRequestsBlocked: 0,
    unexpectedMutationsBlocked: 0,
    financialRequestsBlocked: 0,
    externalRequestsBlocked: 0,
    pageErrors: 0,
    consoleErrors: 0,
    blockedMutationPaths: {},
    adminMutationResponses: [],
    waiterMutationResponses: [],
    productValidationMessages: [],
    productFieldFillBeforeEnvironment: null,
    productFieldFillState: null,
    tlsValidationDisabled: false,
  };
  currentProgress = result;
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
      const isOrderPost = method === 'POST' && url.pathname.toLowerCase() === waiterOrderPath;
      if (isOrderPost) {
        result.orderPostRequests += 1;
        if (!orderPostAdmissionOpen || result.orderPostRequests > 1) {
          if (result.orderPostRequests > 1) result.duplicateOrderPostsBlocked += 1;
          result.unexpectedMutationsBlocked += 1;
          const key = `${method} ${waiterOrderPath}`;
          result.blockedMutationPaths[key] = (result.blockedMutationPaths[key] || 0) + 1;
          return route.abort('blockedbyclient');
        }
      }
      const allowed = method === 'POST' && allowedPostPaths.some((pattern) => pattern.test(url.pathname));
      if (!allowed || financialPath.test(url.pathname)) {
        result.unexpectedMutationsBlocked += 1;
        const normalizedPath = url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id').slice(0, 120);
        const key = `${method} ${normalizedPath}`;
        result.blockedMutationPaths[key] = (result.blockedMutationPaths[key] || 0) + 1;
        return route.abort('blockedbyclient');
      }
    }
    return route.continue();
  };
  const browser = await chromium.launch({ headless: true });
  let adminContext = null;
  let waiterContext = null;
  let adminSessionId = null;
  let waiterSessionId = null;
  let orderPostAdmissionOpen = false;
  try {
    adminContext = await browser.newContext({ ignoreHTTPSErrors: false });
    await adminContext.route('**/*', guardRequest);
    const admin = await adminContext.newPage();
    admin.on('pageerror', () => { result.pageErrors += 1; });
    admin.on('console', (message) => { if (message.type() === 'error') result.consoleErrors += 1; });
    admin.on('response', (response) => {
      try {
        const url = new URL(response.url());
        if (url.origin === baseURL && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(response.request().method().toUpperCase())) {
          result.adminMutationResponses.push({ method: response.request().method().toUpperCase(), path: url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id').slice(0, 120), status: response.status() });
        }
      } catch { /* Ignore non-HTTP browser events. */ }
    });
    stage = 'tenant_slug_id_preflight';
    const tenantLookupResponse = await adminContext.request.get(`http://localhost:${backendPort}${tenantLookupPath}`, { timeout: 10000 });
    result.tenantLookupStatus = tenantLookupResponse.status();
    if (!tenantLookupResponse.ok()) throw new Error('tenant_slug_lookup_failure');
    const tenantLookup = await tenantLookupResponse.json();
    if (tenantLookup?.id !== tenantId || tenantLookup?.slug !== tenant) throw new Error('tenant_slug_id_mismatch');
    result.tenantIdentityVerified = true;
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
    const adminSessionResponse = await adminContext.request.get(`${baseURL}/api/auth/session`, { timeout: 10000 });
    if (!adminSessionResponse.ok()) throw new Error('admin_session_readback_failure');
    adminSessionId = (await adminSessionResponse.json())?.session_id;
    if (!isSessionId(adminSessionId)) throw new Error('admin_session_id_unavailable');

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
      const productPost = admin.waitForResponse((r) => r.request().method() === 'POST' && /produto/i.test(new URL(r.url()).pathname));
      stage = 'product_form_submit';
      await productDialog.getByRole('button', { name: 'Salvar' }).click();
      stage = 'product_post_response';
      let productResponse;
      try { productResponse = await productPost; }
      catch (error) {
        result.productValidationMessages = (await productDialog.locator('.text-destructive').allTextContents()).map((text) => text.replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean).slice(0, 8);
        throw error;
      }
      result.productCreateStatus = productResponse.status();
      if (!productResponse.ok()) throw new Error('product_create_http_failure');
      await admin.getByText(productName, { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
      result.productCreated = true;
    }
    waiterContext = await browser.newContext({ ignoreHTTPSErrors: false });
    const waiter = await waiterContext.newPage();
    const orderPosts = [];
    await waiterContext.route('**/*', guardRequest);
    waiter.on('pageerror', () => { result.pageErrors += 1; });
    waiter.on('console', (message) => { if (message.type() === 'error') result.consoleErrors += 1; });
    waiter.on('response', (response) => {
      try {
        const url = new URL(response.url());
        if (url.origin === baseURL && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(response.request().method().toUpperCase())) {
          result.waiterMutationResponses.push({ method: response.request().method().toUpperCase(), path: url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id').slice(0, 120), status: response.status() });
        }
        if (url.origin === baseURL && response.request().method() === 'POST' && url.pathname.toLowerCase() === waiterOrderPath) {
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
    const waiterSessionResponse = await waiterContext.request.get(`${baseURL}/api/auth/session`, { timeout: 10000 });
    if (!waiterSessionResponse.ok()) throw new Error('waiter_session_readback_failure');
    waiterSessionId = (await waiterSessionResponse.json())?.session_id;
    if (!isSessionId(waiterSessionId)) throw new Error('waiter_session_id_unavailable');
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
    const orderResponsePromise = waiter.waitForResponse(
      (r) => r.request().method() === 'POST' && new URL(r.url()).origin === baseURL && new URL(r.url()).pathname.toLowerCase() === waiterOrderPath,
      { timeout: waiterOrderObserverTimeoutMs },
    );
    orderPostAdmissionOpen = true;
    let orderResponse;
    try {
      await orderButton.click();
      orderResponse = await orderResponsePromise;
    } finally {
      orderPostAdmissionOpen = false;
    }
    result.orderResponseStatus = orderResponse.status();
    result.successfulOrderPosts = orderPosts.filter((post) => post.status === 201).length;
    if (orderResponse.status() !== 201) throw new Error('order_submit_http_failure');
    if (result.orderPostRequests !== 1 || result.successfulOrderPosts !== 1 || result.duplicateOrderPostsBlocked !== 0) throw new Error('order_post_not_exactly_once');
    const {
      id: returnedOrderId,
      tenantId: camelTenantId,
      tenant_id: snakeTenantId,
      status: returnedOrderStatus,
      total: returnedOrderTotal,
    } = await orderResponse.json();
    const returnedOrderTenantId = camelTenantId ?? snakeTenantId;
    const returnedOrderAmountMinor = toMinorUnits(returnedOrderTotal);
    if (typeof returnedOrderId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(returnedOrderId)) throw new Error('order_response_id_invalid');
    result.orderIdSha256 = createHash('sha256').update(returnedOrderId).digest('hex');
    result.orderStatus = typeof returnedOrderStatus === 'string' ? returnedOrderStatus : null;
    result.orderAmountMinor = returnedOrderAmountMinor;
    result.orderTenantMatchesExpected = returnedOrderTenantId === tenantId;
    if (!result.orderTenantMatchesExpected || result.orderStatus !== 'FEITO' || result.orderAmountMinor === null) throw new Error('order_response_identity_or_amount_invalid');

    stage = 'order_authenticated_get_readback';
    const orderGet = await waiter.evaluate(async (orderId) => {
      const response = await fetch(`/api/proxy/pedidos/${encodeURIComponent(orderId)}`, {
        method: 'GET', credentials: 'same-origin', cache: 'no-store',
      });
      let data = null;
      try { data = await response.json(); } catch { /* Return only the status and selected fields below. */ }
      const amount = typeof data?.total === 'number' || typeof data?.total === 'string' ? Number(data.total) : Number.NaN;
      return {
        httpStatus: response.status,
        id: typeof data?.id === 'string' ? data.id : null,
        tenantId: typeof data?.tenantId === 'string' ? data.tenantId : (typeof data?.tenant_id === 'string' ? data.tenant_id : null),
        status: typeof data?.status === 'string' ? data.status : null,
        amountMinor: Number.isFinite(amount) && amount >= 0 ? Math.round((amount + Number.EPSILON) * 100) : null,
      };
    }, returnedOrderId);
    result.orderGetStatus = orderGet.httpStatus;
    result.orderGetSameId = orderGet.id === returnedOrderId;
    result.orderGetSameTenant = orderGet.tenantId === tenantId && orderGet.tenantId === returnedOrderTenantId;
    result.orderGetSameStatus = orderGet.status === result.orderStatus;
    result.orderGetSameAmount = orderGet.amountMinor === result.orderAmountMinor;
    if (orderGet.httpStatus !== 200 || !result.orderGetSameId || !result.orderGetSameTenant || !result.orderGetSameStatus || !result.orderGetSameAmount) {
      throw new Error('order_authenticated_get_readback_mismatch');
    }
    await waiter.getByText(/Pedido enviado para a cozinha!/i).waitFor({ state: 'visible', timeout: 15000 });
    if (result.providerRequestsBlocked !== 0) throw new Error('unexpected_provider_request_blocked');
    if (result.financialRequestsBlocked !== 0) throw new Error('financial_endpoint_requested');
    if (result.externalRequestsBlocked !== 0) throw new Error('external_network_request_blocked');
    if (result.unexpectedMutationsBlocked !== 0) throw new Error('unexpected_mutation_blocked');
    if (result.pageErrors !== 0) throw new Error('browser_page_error');
    if (result.consoleErrors !== 0) throw new Error('browser_console_error');
    result.orderSubmitted = true;
    result.success = true;
  } finally {
    const adminLogout = await logoutContext(adminContext, adminSessionId);
    result.adminLogoutStatus = adminLogout.status;
    result.adminLogoutConfirmed = adminLogout.confirmed;
    const waiterLogout = await logoutContext(waiterContext, waiterSessionId);
    result.waiterLogoutStatus = waiterLogout.status;
    result.waiterLogoutConfirmed = waiterLogout.confirmed;
    try { await adminContext?.close(); } catch { /* Browser shutdown is the final cleanup fallback. */ }
    try { await waiterContext?.close(); } catch { /* Browser shutdown is the final cleanup fallback. */ }
    await browser.close();
  }
  if (result.success && (!result.adminLogoutConfirmed || !result.waiterLogoutConfirmed)) {
    stage = 'logout_cleanup';
    result.success = false;
    throw new Error('session_logout_not_confirmed');
  }
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

main().catch((error) => {
  const kind = String(error && error.name || 'Error').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 32);
  process.stdout.write(`${JSON.stringify({ ...(currentProgress || {}), success: false, failureStage: stage, failureClass: kind })}\n`);
  process.stderr.write(`order_flow_failed:${stage}:${kind}\n`);
  process.exitCode = 1;
});
