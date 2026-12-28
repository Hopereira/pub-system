import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { loginAsCaixa, loginAsCozinheiro, loginAsGarcom } from '../helpers/personas';

type PersistedItem = {
  produto?: { id?: string };
  status?: string;
  quantidade?: number;
};

type PersistedPedido = { itens?: PersistedItem[] };

type JourneyMilestone = {
  stage: string;
  status: 'started' | 'passed' | 'failed';
  elapsedSinceStartMs: number;
  durationMs?: number;
};

type CommercialRenderDiagnostic = {
  checkpoint: 'after-check-in' | 'after-comanda-navigation';
  session: {
    tokenPresent: boolean;
    appRole: string;
    tenantContextPresent: boolean;
    subjectPresent: boolean;
    route: 'login' | 'dashboard' | 'other';
  };
  checkInActiveVisible: boolean;
  serverIdentity: { httpStatus: number | null; role: string; tenantContextPresent: boolean; error: string | null };
  comanda: {
    databaseStatus: string;
    apiHttpStatus: number | null;
    apiStatus: string;
    browserApiHttpStatus: number | null;
    browserStatus: string;
    browserStatusObserved: boolean;
  };
  render: {
    isGarcom: boolean;
    comandaAberta: boolean;
    shouldRenderAddItems: boolean | null;
    addItemsButtonPresent: boolean;
    comandaStillLoading: boolean;
    comandaLoadErrorVisible: boolean;
    cookiePreferencesOverlayVisible: boolean;
  };
  errors: string[];
};

type SanitizedFailure = {
  stage: string;
  operation: string;
  errorName: string;
  message: string;
};

const FIXTURE_REQUEST_TIMEOUT_MS = 15_000;
const DIAGNOSTIC_REQUEST_TIMEOUT_MS = 8_000;
const STAGE_TIMEOUT_MS = 20_000;
const OPERATION_TIMEOUT_MS = 10_000;
const KITCHEN_STAGE_TIMEOUT_MS = 60_000;
const CLEANUP_TIMEOUT_MS = 5_000;
const JOURNEY_TIMEOUT_MS = 180_000;

function sanitizeFailure(error: unknown): Pick<SanitizedFailure, 'errorName' | 'message'> {
  const rawName = error instanceof Error ? error.name : '';
  const rawMessage = error instanceof Error ? error.message : '';
  const errorName = rawName === 'TimeoutError'
    ? 'TimeoutError'
    : rawName === 'AssertionError'
      ? 'AssertionError'
      : error instanceof Error
        ? 'Error'
        : 'UnknownError';
  const message = /timeout|timed out|exceeded.*time/i.test(rawMessage)
    ? 'operation_timeout'
    : /strict mode|locator|expect|expected|received/i.test(rawMessage)
      ? 'locator_or_assertion_failure'
      : /net::|econn|socket|navigation/i.test(rawMessage)
        ? 'browser_or_network_failure'
        : 'operation_failed';
  return { errorName, message };
}

const sanitizeRole = (value: unknown): string => {
  const role = typeof value === 'string' ? value.toUpperCase() : '';
  return ['ADMIN', 'GARCOM', 'CAIXA', 'COZINHEIRO', 'BARTENDER', 'GERENTE', 'SUPER_ADMIN'].includes(role)
    ? role
    : role ? 'other' : 'missing';
};

async function readBrowserSession(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const token = sessionStorage.getItem('access_token');
    let claims: Record<string, unknown> = {};
    if (token) {
      try {
        const payload = token.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/');
        if (payload) {
          const paddedPayload = payload.padEnd(Math.ceil(payload.length / 4) * 4, '=');
          claims = JSON.parse(atob(paddedPayload)) as Record<string, unknown>;
        }
      } catch {
        claims = {};
      }
    }
    // Mirrors the page's render predicate, which reads user.cargo directly.
    const rawRole = claims.cargo;
    const role = typeof rawRole === 'string' ? rawRole.toUpperCase() : '';
    const route = location.pathname.startsWith('/login')
      ? 'login'
      : location.pathname.startsWith('/dashboard') ? 'dashboard' : 'other';
    return {
      token,
      tokenPresent: Boolean(token),
      appRole: ['ADMIN', 'GARCOM', 'CAIXA', 'COZINHEIRO', 'BARTENDER', 'GERENTE', 'SUPER_ADMIN'].includes(role)
        ? role
        : role ? 'other' : 'missing',
      tenantContextPresent: Boolean(claims.tenantId ?? claims.tenant_id ?? claims.empresaId),
      subjectPresent: Boolean(claims.sub ?? claims.id ?? claims.userId),
      route: route as 'login' | 'dashboard' | 'other',
    };
  });
}

async function readServerIdentity(
  request: import('@playwright/test').APIRequestContext,
  apiUrl: string,
  token: string | null,
  tenantId: string,
): Promise<CommercialRenderDiagnostic['serverIdentity']> {
  if (!token) return { httpStatus: null, role: 'missing', tenantContextPresent: false, error: 'session_token_missing' };
  try {
    const response = await request.get(`${apiUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${token}`, 'x-tenant-id': tenantId },
      timeout: DIAGNOSTIC_REQUEST_TIMEOUT_MS,
    });
    const status = response.status();
    if (!response.ok()) {
      return {
        httpStatus: status,
        role: 'unavailable',
        tenantContextPresent: false,
        error: status === 401 || status === 403 ? 'authorization_denied' : status === 404 ? 'identity_endpoint_missing' : 'identity_request_failed',
      };
    }
    const body = await response.json().catch(() => ({}));
    return {
      httpStatus: status,
      role: sanitizeRole(body?.cargo ?? body?.role ?? body?.user?.cargo ?? body?.user?.role),
      tenantContextPresent: Boolean(body?.tenant_id ?? body?.tenantId ?? body?.empresaId ?? body?.user?.empresaId),
      error: null,
    };
  } catch {
    return { httpStatus: null, role: 'unavailable', tenantContextPresent: false, error: 'identity_request_failed' };
  }
}

function readDatabaseComandaStatus(comandaId: string, tenantId: string): { status: string; error: string | null } {
  const safeId = (value: string) => value.replace(/'/g, "''");
  const sql = `WITH tenant_scope AS (SELECT set_config('app.current_tenant_id', '${safeId(tenantId)}', true)) SELECT c.status FROM comandas c CROSS JOIN tenant_scope WHERE c.id = '${safeId(comandaId)}'::uuid AND c.tenant_id = '${safeId(tenantId)}'::uuid`;
  const result = spawnSync('psql', [
    '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', sql,
  ], {
    encoding: 'utf8',
    timeout: 5_000,
    env: {
      ...process.env,
      PGHOST: process.env.DB_HOST || 'localhost',
      PGPORT: process.env.DB_PORT || '5432',
      PGUSER: process.env.DB_USER || '',
      PGPASSWORD: process.env.DB_PASSWORD || '',
      PGDATABASE: process.env.DB_DATABASE || '',
      PGCONNECT_TIMEOUT: '5',
    },
  });
  if (result.error || result.status !== 0) {
    const stderr = String(result.stderr || '');
    const processErrorCode = result.error && 'code' in result.error ? result.error.code : undefined;
    return {
      status: 'unavailable',
      error: /permission denied|insufficient privilege/i.test(stderr)
        ? 'database_read_denied'
        : /could not connect|connection refused|timeout/i.test(stderr) || processErrorCode === 'ENOENT'
          ? 'database_connection_failed'
          : 'database_query_failed',
    };
  }
  const status = String(result.stdout || '').trim().split(/\r?\n/).filter(Boolean).at(-1) || '';
  return {
    status: ['ABERTA', 'FECHADA', 'PAGA'].includes(status) ? status : status ? 'other' : 'not_found',
    error: null,
  };
}

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

/**
 * Synthetic hosted UI journey from waiter product entry through kitchen,
 * delivery, cashier comanda closure, and zero-difference cash reconciliation.
 * PIX here is only the restaurant's recorded tender; this flow calls no PSP.
 */
test('GARCOM → preparo → entrega → CAIXA fecha e concilia a comanda', async ({ browser, page, request }, testInfo) => {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
  const tenantSlug = process.env.E2E_TENANT_SLUG;
  const adminEmail = process.env.E2E_ADMIN_EMAIL;
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;

  test.skip(!tenantSlug || !adminEmail || !adminPassword, 'E2E tenant/admin fixture is required');

  // The observed run hit Playwright's 30s test timeout, which includes setup.
  // Use a bounded 180s journey budget and tighter per-request, per-stage,
  // per-operation, and cleanup deadlines so a hang fails at its exact step.
  test.setTimeout(JOURNEY_TIMEOUT_MS);

  const journeyStartedAt = Date.now();
  const journeyMilestones: JourneyMilestone[] = [];
  const commercialRenderDiagnostics: CommercialRenderDiagnostic[] = [];
  const browserComandaState: { httpStatus: number | null; status: string } = { httpStatus: null, status: 'not_observed' };
  const browserErrorCategories = new Set<string>();
  const cleanupFailures: SanitizedFailure[] = [];
  let originalFailure: unknown;
  let failureEvidence: SanitizedFailure | undefined;
  let currentStage = 'fixture.admin-login';
  let currentOperation = currentStage;

  const recordFailure = (stageName: string, operationName: string, error: unknown) => {
    if (!failureEvidence) {
      failureEvidence = { stage: stageName, operation: operationName, ...sanitizeFailure(error) };
    }
  };
  const markMilestone = (name: string) => {
    const startedAt = Date.now();
    const entry: JourneyMilestone = {
      stage: name,
      status: 'started',
      elapsedSinceStartMs: startedAt - journeyStartedAt,
    };
    journeyMilestones.push(entry);
    return {
      pass: () => { entry.status = 'passed'; entry.durationMs = Date.now() - startedAt; },
      fail: () => { entry.status = 'failed'; entry.durationMs = Date.now() - startedAt; },
    };
  };
  const stage = async <T>(name: string, action: () => Promise<T>, timeoutMs = STAGE_TIMEOUT_MS): Promise<T> => {
    const previousStage = currentStage;
    const previousOperation = currentOperation;
    currentStage = name;
    currentOperation = name;
    const progress = markMilestone(name);
    try {
      const result = await test.step(name, action, { timeout: timeoutMs });
      progress.pass();
      return result;
    } catch (error) {
      progress.fail();
      recordFailure(name, currentOperation, error);
      throw error;
    } finally {
      currentStage = previousStage;
      currentOperation = previousOperation;
    }
  };
  const operation = async <T>(name: string, action: () => Promise<T>, timeoutMs = OPERATION_TIMEOUT_MS): Promise<T> => {
    const previousOperation = currentOperation;
    currentOperation = name;
    const progress = markMilestone(name);
    try {
      const result = await test.step(name, action, { timeout: timeoutMs });
      progress.pass();
      return result;
    } catch (error) {
      progress.fail();
      recordFailure(currentStage, name, error);
      throw error;
    } finally {
      currentOperation = previousOperation;
    }
  };
  const writeFailureEvidence = async () => {
    await writeFile(
      testInfo.outputPath('sanitized-journey-progress.json'),
      JSON.stringify({
        schemaVersion: 3,
        budgetsMs: {
          journey: JOURNEY_TIMEOUT_MS,
          fixtureRequest: FIXTURE_REQUEST_TIMEOUT_MS,
          stage: STAGE_TIMEOUT_MS,
          operation: OPERATION_TIMEOUT_MS,
          kitchenStage: KITCHEN_STAGE_TIMEOUT_MS,
          cleanup: CLEANUP_TIMEOUT_MS,
        },
        failure: failureEvidence,
        cleanupFailures,
        milestones: journeyMilestones,
        commercialRenderDiagnostics,
      }),
      'utf8',
    );
  };
  page.setDefaultTimeout(OPERATION_TIMEOUT_MS);
  page.setDefaultNavigationTimeout(15_000);

  let cozinhaContextForCleanup: Awaited<ReturnType<typeof browser.newContext>> | undefined;
  let caixaContextForCleanup: Awaited<ReturnType<typeof browser.newContext>> | undefined;
  let journeyFailed = false;
  const closeContext = async (name: string, close: () => Promise<void>) => {
    const progress = markMilestone(name);
    try {
      await test.step(name, close, { timeout: CLEANUP_TIMEOUT_MS });
      progress.pass();
    } catch (error) {
      progress.fail();
      cleanupFailures.push({ stage: 'cleanup', operation: name, ...sanitizeFailure(error) });
      journeyFailed = true;
    }
  };

  try {
    const loginResponse = await stage('fixture.admin-login', () => request.post(`${apiUrl}/auth/login`, {
      headers: { 'x-tenant-slug': tenantSlug! },
      data: { email: adminEmail!, senha: adminPassword! },
      timeout: FIXTURE_REQUEST_TIMEOUT_MS,
    }), 20_000);
    const login = await stage('fixture.validate-admin-tenant-context', async () => {
      expect(loginResponse.ok()).toBeTruthy();
      const body = await loginResponse.json();
      expect(body.access_token).toBeTruthy();
      expect(body.tenant_id).toBeTruthy();
      return body;
    });

    const tenantHeaders = {
      Authorization: `Bearer ${login.access_token}`,
      'x-tenant-id': login.tenant_id,
    };
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    const productName = `Produto E2E Fluxo Caixa ${suffix}`;
    const mesaNumero = 1_000 + Math.floor(Math.random() * 999_000);

    const ambiente = await stage('fixture.create-ambiente', async () => {
      const response = await request.post(`${apiUrl}/ambientes`, {
        headers: tenantHeaders,
        data: { nome: `Ambiente E2E Fluxo ${suffix}`, tipo: 'PREPARO' },
        timeout: FIXTURE_REQUEST_TIMEOUT_MS,
      });
      expect(response.ok()).toBeTruthy();
      return response.json();
    });

    const mesa = await stage('fixture.create-mesa-associada-ao-ambiente', async () => {
      const response = await request.post(`${apiUrl}/mesas`, {
        headers: tenantHeaders,
        data: { numero: mesaNumero, ambienteId: ambiente.id },
        timeout: FIXTURE_REQUEST_TIMEOUT_MS,
      });
      expect(response.ok()).toBeTruthy();
      const body = await response.json();
      expect(body.ambienteId ?? body.ambiente?.id).toBe(ambiente.id);
      return body;
    });

    const comanda = await stage('fixture.create-comanda', async () => {
      const response = await request.post(`${apiUrl}/comandas`, {
        headers: tenantHeaders,
        data: { mesaId: mesa.id },
        timeout: FIXTURE_REQUEST_TIMEOUT_MS,
      });
      expect(response.ok()).toBeTruthy();
      const body = await response.json();
      expect(body.id).toBeTruthy();
      return body;
    });

    const produto = await stage('fixture.create-produto-associado-ao-ambiente', async () => {
      const response = await request.post(`${apiUrl}/produtos`, {
        headers: tenantHeaders,
        multipart: {
          nome: productName,
          descricao: 'Produto sintético para jornada hospedada de caixa',
          preco: '12.50',
          categoria: 'E2E',
          ambienteId: ambiente.id,
        },
        timeout: FIXTURE_REQUEST_TIMEOUT_MS,
      });
      expect(response.ok()).toBeTruthy();
      const body = await response.json();
      expect(body.id).toBeTruthy();
      expect(body.ambienteId ?? body.ambiente?.id).toBe(ambiente.id);
      return body;
    });

    page.on('pageerror', () => browserErrorCategories.add('uncaught_page_error'));
    page.on('response', async (response) => {
      const requestMethod = response.request().method();
      const responseUrl = response.url();
      if (requestMethod === 'GET' && responseUrl.includes(`/comandas/${comanda.id}`)) {
        browserComandaState.httpStatus = response.status();
        try {
          const body = await response.json();
          const status = typeof body?.status === 'string' ? body.status.toUpperCase() : '';
          browserComandaState.status = ['ABERTA', 'FECHADA', 'PAGA'].includes(status)
            ? status
            : status ? 'other' : 'missing';
        } catch {
          browserComandaState.status = 'response_unreadable';
        }
      }
      if (responseUrl.includes('/api/proxy/') && response.status() >= 400) {
        browserErrorCategories.add(response.status() === 401 || response.status() === 403
          ? 'api_authorization_denied'
          : response.status() === 404
            ? 'api_resource_not_found'
            : response.status() >= 500 ? 'api_server_error' : 'api_request_failed');
      }
    });

    const captureCommercialRenderDiagnostic = async (
      checkpoint: CommercialRenderDiagnostic['checkpoint'],
    ): Promise<void> => {
      const session = await readBrowserSession(page);
      const [serverIdentity, comandaResponse, renderState, checkInActiveVisible] = await Promise.all([
        readServerIdentity(request, apiUrl, session.token, login.tenant_id),
        request.get(`${apiUrl}/comandas/${comanda.id}`, {
          headers: session.token
            ? { Authorization: `Bearer ${session.token}`, 'x-tenant-id': login.tenant_id }
            : { 'x-tenant-id': login.tenant_id },
          timeout: DIAGNOSTIC_REQUEST_TIMEOUT_MS,
        }).catch(() => null),
        page.evaluate(() => ({
          addItemsButtonPresent: Boolean(document.querySelector('button.fixed.bottom-24')),
          comandaStillLoading: Array.from(document.querySelectorAll('body *'))
            .some((element) => element.childElementCount === 0 && element.textContent?.trim() === 'Carregando detalhes da comanda...'),
          comandaLoadErrorVisible: Array.from(document.querySelectorAll('body *'))
            .some((element) => element.childElementCount === 0 && element.textContent?.trim() === 'Comanda não encontrada ou erro ao carregar.'),
          cookiePreferencesOverlayVisible: Array.from(document.querySelectorAll('[role="dialog"]'))
            .some((element) => element.getAttribute('aria-label') === 'Preferências de cookies'),
        })).catch(() => ({
          addItemsButtonPresent: false,
          comandaStillLoading: false,
          comandaLoadErrorVisible: false,
          cookiePreferencesOverlayVisible: false,
        })),
        page.getByText('Ativo', { exact: true }).isVisible().catch(() => false),
      ]);
      let apiStatus = 'unavailable';
      let apiHttpStatus: number | null = null;
      let comandaApiError: string | null = null;
      if (comandaResponse) {
        apiHttpStatus = comandaResponse.status();
        if (comandaResponse.ok()) {
          const body = await comandaResponse.json().catch(() => null);
          const status = typeof body?.status === 'string' ? body.status.toUpperCase() : '';
          apiStatus = ['ABERTA', 'FECHADA', 'PAGA'].includes(status) ? status : status ? 'other' : 'missing';
        } else {
          apiStatus = 'unavailable';
          comandaApiError = apiHttpStatus === 401 || apiHttpStatus === 403
            ? 'comanda_authorization_denied'
            : apiHttpStatus === 404 ? 'comanda_not_found' : 'comanda_request_failed';
        }
      } else {
        comandaApiError = 'comanda_request_failed';
      }
      const database = readDatabaseComandaStatus(comanda.id, login.tenant_id);
      const appIsGarcom = session.appRole === 'GARCOM' || session.appRole === 'ADMIN';
      const browserStatusObserved = ['ABERTA', 'FECHADA', 'PAGA', 'other'].includes(browserComandaState.status);
      const comandaAberta = browserStatusObserved && browserComandaState.status === 'ABERTA';
      const errors = [
        serverIdentity.error,
        comandaApiError,
        database.error,
        ...browserErrorCategories,
        ...(renderState.comandaLoadErrorVisible ? ['comanda_load_error_visible'] : []),
        ...(renderState.comandaStillLoading ? ['comanda_still_loading'] : []),
      ].filter((value): value is string => Boolean(value));
      commercialRenderDiagnostics.push({
        checkpoint,
        session: {
          tokenPresent: session.tokenPresent,
          appRole: session.appRole,
          tenantContextPresent: session.tenantContextPresent,
          subjectPresent: session.subjectPresent,
          route: session.route,
        },
        checkInActiveVisible,
        serverIdentity,
        comanda: {
          databaseStatus: database.status,
          apiHttpStatus,
          apiStatus,
          browserApiHttpStatus: browserComandaState.httpStatus,
          browserStatus: browserComandaState.status,
          browserStatusObserved,
        },
        render: {
          isGarcom: appIsGarcom,
          comandaAberta,
          shouldRenderAddItems: browserStatusObserved ? appIsGarcom && comandaAberta : null,
          addItemsButtonPresent: renderState.addItemsButtonPresent,
          comandaStillLoading: renderState.comandaStillLoading,
          comandaLoadErrorVisible: renderState.comandaLoadErrorVisible,
          cookiePreferencesOverlayVisible: renderState.cookiePreferencesOverlayVisible,
        },
        errors: [...new Set(errors)],
      });
    };

    const cozinhaContext = await stage('browser.create-kitchen-context', () => browser.newContext());
    cozinhaContextForCleanup = cozinhaContext;
    const caixaContext = await stage('browser.create-cash-context', () => browser.newContext());
    caixaContextForCleanup = caixaContext;

    await stage('garcom.login-check-in', async () => {
      await operation('garcom.login', () => loginAsGarcom(page), 15_000);
      await operation('garcom.clicar-check-in', () => page.getByRole('button', { name: 'Fazer Check-in', exact: true }).click());
      await operation('garcom.confirmar-check-in-ativo', () => expect(page.getByText('Ativo', { exact: true })).toBeVisible());
      await captureCommercialRenderDiagnostic('after-check-in');
    });
    await stage('garcom.adicionar-item', async () => {
      await operation('garcom.abrir-comanda', () => page.goto(`/dashboard/comandas/${comanda.id}`), 15_000);
      await captureCommercialRenderDiagnostic('after-comanda-navigation');
      await operation('garcom.confirmar-mesa-da-comanda', () => expect(page.getByRole('heading', { name: `Comanda da Mesa ${mesaNumero}` })).toBeVisible());
      await operation('garcom.recusar-cookies-nao-essenciais', async () => {
        const cookieDialog = page.getByRole('dialog', { name: 'Preferências de cookies', exact: true });
        if (await cookieDialog.isVisible()) {
          await cookieDialog.getByRole('button', { name: 'Recusar não essenciais', exact: true }).click();
          await expect(cookieDialog).toBeHidden();
        }
      });
      await operation('garcom.abrir-seletor-de-itens', () => page.locator('button.fixed.bottom-24').click());
      await operation('garcom.confirmar-dialogo-de-itens', () => expect(page.getByRole('heading', { name: 'Adicionar Itens ao Pedido' })).toBeVisible());
      await operation('garcom.filtrar-produto-de-fixture', () => page.getByPlaceholder('Pesquisar produto...').fill(productName));
      const productOption = page.getByText(productName, { exact: true }).first();
      await operation('garcom.localizar-produto-filtrado', () => expect(productOption).toBeVisible());
      await operation('garcom.selecionar-produto', () => productOption.click());
      await operation('garcom.adicionar-uma-unidade-a-comanda', () => page.getByRole('button', { name: /Adicionar 1 Iten/ }).click());
      await operation('garcom.confirmar-dialogo-fechado', () => expect(page.getByRole('heading', { name: 'Adicionar Itens ao Pedido' })).toBeHidden());
      await operation('garcom.confirmar-item-na-comanda', () => expect(page.locator('li').filter({ hasText: productName })).toContainText(productName));
    });

    await stage('pedido.validar-persistencia-antes-da-cozinha', async () => {
      const persistedResponse = await operation('pedido.consultar-comanda-apos-adicao', () => request.get(`${apiUrl}/comandas/${comanda.id}`, {
        headers: tenantHeaders,
        timeout: FIXTURE_REQUEST_TIMEOUT_MS,
      }), 15_000);
      await operation('pedido.validar-http-da-consulta', async () => expect(persistedResponse.ok()).toBeTruthy());
      const persistedComanda = await operation('pedido.ler-comanda-persistida', () => persistedResponse.json());
      const persistedItem = persistedComanda.pedidos
        ?.flatMap((pedido: PersistedPedido) => pedido.itens ?? [])
        .find((item: PersistedItem) => item.produto?.id === produto.id);
      await operation('pedido.confirmar-item-persistido-com-quantidade-e-status', async () => {
        expect(persistedItem?.status).toBe('FEITO');
        expect(persistedItem?.quantidade).toBe(1);
      });
    });

    const cozinhaPage = await stage('browser.create-kitchen-page', () => cozinhaContext.newPage());
    cozinhaPage.setDefaultTimeout(OPERATION_TIMEOUT_MS);
    cozinhaPage.setDefaultNavigationTimeout(15_000);
    await stage('cozinha.preparar-e-marcar-pronto', async () => {
      await operation('cozinha.login', () => loginAsCozinheiro(cozinhaPage), 15_000);
      await operation('cozinha.abrir-pedidos-do-ambiente', () => cozinhaPage.goto(`/dashboard/operacional/${ambiente.id}`), 15_000);
      await operation('cozinha.clicar-check-in', () => cozinhaPage.getByRole('button', { name: 'Fazer Check-in', exact: true }).click());
      await operation('cozinha.confirmar-check-in-ativo', () => expect(cozinhaPage.getByText('Ativo', { exact: true })).toBeVisible());
      const mesaLabel = cozinhaPage.getByText(`Mesa ${mesaNumero}`, { exact: true });
      const cozinhaPedidoCard = mesaLabel.locator('xpath=../..');
      await operation('cozinha.confirmar-mesa-da-comanda-no-ambiente', () => expect(cozinhaPedidoCard).toBeVisible());
      const cozinhaItem = cozinhaPedidoCard.getByText(productName, { exact: true }).locator('xpath=../..');
      await operation('cozinha.localizar-pedido-do-produto-no-ambiente', () => expect(cozinhaItem).toBeVisible());
      await operation('cozinha.marcar-em-preparo', () => cozinhaItem.getByRole('button', { name: 'Em Preparo', exact: true }).click());

      const itemEmPreparo = cozinhaPage
        .getByRole('heading', { name: 'Em Preparo', exact: true })
        .locator('..')
        .getByText(productName, { exact: true })
        .locator('xpath=../..');
      await operation('cozinha.confirmar-botao-pronto', () => expect(itemEmPreparo.getByRole('button', { name: 'Pronto', exact: true })).toBeVisible());
      await operation('cozinha.marcar-pronto', () => itemEmPreparo.getByRole('button', { name: 'Pronto', exact: true }).click());

      const itemPronto = cozinhaPage
        .getByRole('heading', { name: 'Pronto', exact: true })
        .locator('..')
        .getByText(productName, { exact: true })
        .locator('xpath=../..');
      await operation('cozinha.confirmar-disponivel-para-retirada', () => expect(itemPronto).toContainText('Disponível para retirada'));
    }, KITCHEN_STAGE_TIMEOUT_MS);

    await stage('garcom.retirar-e-entregar', async () => {
      await operation('garcom.abrir-pedidos-prontos', () => page.goto('/dashboard/operacional/pedidos-prontos'), 15_000);
      const retirar = page.getByRole('button', { name: 'Retirar da cozinha', exact: true });
      await operation('garcom.localizar-acao-de-retirada', () => expect(retirar).toBeVisible());
      await operation('garcom.registrar-retirada', () => retirar.click());
      const entregar = page.getByRole('button', { name: 'Entregar ao cliente', exact: true });
      await operation('garcom.localizar-acao-de-entrega', () => expect(entregar).toBeVisible());
      await operation('garcom.registrar-entrega', () => entregar.click());
      await operation('garcom.confirmar-status-entregue', () => expect(page.getByText('ENTREGUE', { exact: true })).toBeVisible());
    });

    const caixaPage = await stage('browser.create-cash-page', () => caixaContext.newPage());
    caixaPage.setDefaultTimeout(OPERATION_TIMEOUT_MS);
    caixaPage.setDefaultNavigationTimeout(15_000);
    await stage('caixa.login-e-check-in', async () => {
      await operation('caixa.login', () => loginAsCaixa(caixaPage), 15_000);
      await operation('caixa.clicar-check-in', () => caixaPage.getByRole('button', { name: 'Fazer Check-in', exact: true }).click());
      await operation('caixa.confirmar-check-in-ativo', () => expect(caixaPage.getByText('Ativo', { exact: true })).toBeVisible());
    });
    await stage('caixa.abrir-dialogo', async () => {
      await caixaPage.getByRole('button', { name: 'Abrir Caixa', exact: true }).click();
    });
    const aberturaDialog = caixaPage.getByRole('dialog');
    await stage('caixa.validar-dialogo-de-abertura', async () => {
      await expect(aberturaDialog.getByRole('heading', { name: 'Abertura de Caixa' })).toBeVisible();
      await aberturaDialog.getByLabel(/Valor Inicial em Dinheiro/).fill('0.00');
    });
    const aberturaResponsePromise = caixaPage.waitForResponse((response) =>
      response.url().endsWith('/caixa/abertura') && response.request().method() === 'POST',
    );
    await stage('caixa.clicar-abrir-caixa', async () => {
      await aberturaDialog.getByRole('button', { name: 'Abrir Caixa', exact: true }).click();
    });
    const aberturaResponse = await stage('caixa.aguardar-post-abertura', () => aberturaResponsePromise);
    const abertura = await stage('caixa.validar-resposta-abertura', async () => {
      expect(aberturaResponse.ok()).toBeTruthy();
      const responseBody = await aberturaResponse.json();
      expect(responseBody.id).toBeTruthy();
      return { id: responseBody.id as string };
    });

    await stage('caixa.ir-para-comanda', () => caixaPage.goto(`/dashboard/comandas/${comanda.id}`));
    const fecharComanda = caixaPage.getByRole('button', { name: 'Confirmar Pagamento e Fechar Comanda', exact: true });
    await stage('caixa.aguardar-acao-de-fechamento-disponivel', () => expect(fecharComanda).toBeEnabled());
    await stage('caixa.abrir-dialogo-de-pagamento', () => fecharComanda.click());
    const pagamentoDialog = caixaPage.getByRole('dialog');
    await stage('caixa.selecionar-pix', () => pagamentoDialog.getByLabel('PIX', { exact: true }).click());
    const fecharComandaResponsePromise = caixaPage.waitForResponse((response) =>
      response.url().endsWith(`/comandas/${comanda.id}/fechar`) && response.request().method() === 'PATCH',
    );
    await stage('caixa.confirmar-fechamento-comanda', () => pagamentoDialog.getByRole('button', { name: 'Confirmar Pagamento', exact: true }).click());
    const fecharComandaResponse = await stage('caixa.aguardar-patch-comanda', () => fecharComandaResponsePromise);
    await stage('caixa.validar-resposta-fechamento-comanda', async () => {
      expect(fecharComandaResponse.ok()).toBeTruthy();
    });

    await stage('caixa.validar-comanda-persistida', async () => {
      const persistedComandaResponse = await request.get(`${apiUrl}/comandas/${comanda.id}`, {
        headers: tenantHeaders,
        timeout: FIXTURE_REQUEST_TIMEOUT_MS,
      });
      expect(persistedComandaResponse.ok()).toBeTruthy();
      const persistedComanda = await persistedComandaResponse.json();
      expect(persistedComanda.status).toBe('FECHADA');
      const persistedItem = persistedComanda.pedidos
        ?.flatMap((pedido: PersistedPedido) => pedido.itens ?? [])
        .find((item: PersistedItem) => item.produto?.id === produto.id);
      expect(persistedItem?.status).toBe('ENTREGUE');
      expect(persistedItem?.quantidade).toBe(1);
    });

    await stage('caixa.ir-para-painel', () => caixaPage.goto('/caixa'));
    await stage('caixa.abrir-dialogo-de-fechamento', () => caixaPage.getByRole('button', { name: 'Fechar Caixa', exact: true }).click());
    const fechamentoDialog = caixaPage.getByRole('dialog');
    await stage('caixa.validar-dialogo-de-fechamento', () => expect(fechamentoDialog.getByRole('heading', { name: 'Fechamento de Caixa' })).toBeVisible());
    await stage('caixa.preencher-valores-automaticamente', () => fechamentoDialog.getByRole('button', { name: 'Preencher Valores Automaticamente', exact: true }).click());
    const fechamentoResponsePromise = caixaPage.waitForResponse((response) =>
      response.url().endsWith('/caixa/fechamento') && response.request().method() === 'POST',
    );
    await stage('caixa.clicar-fechar-caixa', async () => {
      await fechamentoDialog.getByRole('button', { name: 'Fechar Caixa', exact: true }).click();
    });
    const fechamentoResponse = await stage('caixa.aguardar-post-fechamento', () => fechamentoResponsePromise);
    await stage('caixa.validar-fechamento-e-diferenca', async () => {
      expect(fechamentoResponse.ok()).toBeTruthy();
      const fechamento = await fechamentoResponse.json();
      expect(Number(fechamento.diferencaTotal)).toBe(0);
      expect(fechamento.aberturaCaixaId).toBe(abertura.id);
    });

    await stage('caixa.validar-resumo-e-conciliacao', async () => {
      const resumoResponse = await request.get(`${apiUrl}/caixa/${abertura.id}/resumo`, {
        headers: tenantHeaders,
        timeout: FIXTURE_REQUEST_TIMEOUT_MS,
      });
      expect(resumoResponse.ok()).toBeTruthy();
      const resumo = await resumoResponse.json();
      const vendas = resumo.movimentacoes.filter((movimentacao: { tipo?: string }) =>
        movimentacao.tipo === 'VENDA',
      );
      expect(vendas).toHaveLength(1);
      expect(vendas[0].comandaId).toBe(comanda.id);
      expect(vendas[0].formaPagamento).toBe('PIX');
      expect(Number(vendas[0].valor)).toBe(12.5);
    });
  } catch (error) {
    originalFailure = error;
    journeyFailed = true;
    recordFailure(currentStage, currentOperation, error);
    // Store the first failure before cleanup, which previously masked it.
    try {
      await writeFailureEvidence();
    } catch {
      // Preserve the journey error; try writing again after bounded cleanup.
    }
  }

  if (cozinhaContextForCleanup) {
    await closeContext('cleanup.close-kitchen-context', () => cozinhaContextForCleanup!.close());
  }
  if (caixaContextForCleanup) {
    await closeContext('cleanup.close-cash-context', () => caixaContextForCleanup!.close());
  }

  if (journeyFailed || cleanupFailures.length > 0) {
    try {
      await writeFailureEvidence();
    } catch (error) {
      if (!originalFailure) originalFailure = error;
    }
  }
  if (originalFailure) throw originalFailure;
  if (cleanupFailures.length > 0) {
    throw new Error('Journey completed but browser context cleanup failed; see sanitized milestone artifact.');
  }
});
