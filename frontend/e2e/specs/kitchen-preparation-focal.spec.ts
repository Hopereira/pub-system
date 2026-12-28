import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { loginAsCozinheiro } from '../helpers/personas';

type PersistedItem = { id?: string; produto?: { id?: string }; status?: string; quantidade?: number };
type PersistedComanda = { pedidos?: Array<{ itens?: PersistedItem[] }> };
type Milestone = { stage: string; status: 'started' | 'passed' | 'failed'; elapsedMs: number; durationMs?: number };

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('COZINHEIRO prepara e marca pronto sem repetir a jornada do garçom', async ({ browser, request }, testInfo) => {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
  const tenantSlug = process.env.E2E_TENANT_SLUG;
  const adminEmail = process.env.E2E_ADMIN_EMAIL;
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;
  test.skip(!tenantSlug || !adminEmail || !adminPassword, 'E2E tenant/admin fixture is required');
  test.setTimeout(120_000);

  const startedAt = Date.now();
  const milestones: Milestone[] = [];
  const http: Array<{ operation: string; status: number }> = [];
  const observations: Array<Record<string, string | number | boolean>> = [];
  const cleanupFailures: string[] = [];
  let currentStage = 'fixture.admin-login';
  let currentOperation = currentStage;
  let failure: { stage: string; operation: string; errorName: string; message: string } | undefined;
  let originalFailure: unknown;
  let context: Awaited<ReturnType<typeof browser.newContext>> | undefined;

  const sanitize = (error: unknown) => ({
    errorName: error instanceof Error && error.name === 'TimeoutError' ? 'TimeoutError' : error instanceof Error ? 'Error' : 'UnknownError',
    message: error instanceof Error && /timeout|timed out|exceeded.*time/i.test(error.message) ? 'operation_timeout' : 'operation_failed',
  });
  const recordFailure = (stageName: string, operationName: string, error: unknown) => {
    if (!failure) failure = { stage: stageName, operation: operationName, ...sanitize(error) };
  };
  const startMilestone = (name: string) => {
    const at = Date.now();
    const row: Milestone = { stage: name, status: 'started', elapsedMs: at - startedAt };
    milestones.push(row);
    return { pass: () => { row.status = 'passed'; row.durationMs = Date.now() - at; }, fail: () => { row.status = 'failed'; row.durationMs = Date.now() - at; } };
  };
  const stage = async <T>(name: string, action: () => Promise<T>, timeoutMs = 30_000): Promise<T> => {
    const previousStage = currentStage;
    const previousOperation = currentOperation;
    currentStage = name;
    currentOperation = name;
    const progress = startMilestone(name);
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
  const operation = async <T>(name: string, action: () => Promise<T>, timeoutMs = 10_000): Promise<T> => {
    const previousOperation = currentOperation;
    currentOperation = name;
    const progress = startMilestone(name);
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
  const writeFailure = async () => writeFile(testInfo.outputPath('sanitized-journey-progress.json'), JSON.stringify({
    schemaVersion: 1,
    focus: 'kitchen_only',
    failure,
    cleanupFailures,
    milestones,
    http,
    observations,
    fixture: { environmentType: 'PREPARO', productStatusBeforeKitchen: 'FEITO', quantity: 1 },
  }), 'utf8');

  try {
    const loginResponse = await stage('fixture.admin-login', () => request.post(`${apiUrl}/auth/login`, {
      headers: { 'x-tenant-slug': tenantSlug! }, data: { email: adminEmail!, senha: adminPassword! }, timeout: 15_000,
    }), 20_000);
    http.push({ operation: 'fixture.admin-login', status: loginResponse.status() });
    const login = await stage('fixture.validate-admin-tenant-context', async () => {
      expect(loginResponse.ok()).toBeTruthy();
      const body = await loginResponse.json();
      expect(body.access_token).toBeTruthy();
      expect(body.tenant_id).toBeTruthy();
      return body as { access_token: string; tenant_id: string };
    });
    const headers = { Authorization: `Bearer ${login.access_token}`, 'x-tenant-id': login.tenant_id };
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    const productName = `Produto E2E Cozinha ${suffix}`;
    const mesaNumero = 1_000 + Math.floor(Math.random() * 999_000);

    const ambienteResponse = await stage('fixture.create-preparo-environment', () => request.post(`${apiUrl}/ambientes`, {
      headers, data: { nome: `Ambiente E2E Cozinha ${suffix}`, tipo: 'PREPARO' }, timeout: 15_000,
    }));
    http.push({ operation: 'fixture.create-preparo-environment', status: ambienteResponse.status() });
    const ambiente = await stage('fixture.validate-preparo-environment', async () => {
      expect(ambienteResponse.ok()).toBeTruthy();
      const body = await ambienteResponse.json();
      expect(body.id).toBeTruthy(); expect(body.tipo).toBe('PREPARO');
      return body as { id: string; tipo: string };
    });

    const mesaResponse = await stage('fixture.create-table', () => request.post(`${apiUrl}/mesas`, {
      headers, data: { numero: mesaNumero, ambienteId: ambiente.id }, timeout: 15_000,
    }));
    http.push({ operation: 'fixture.create-table', status: mesaResponse.status() });
    const mesa = await stage('fixture.validate-table', async () => {
      expect(mesaResponse.ok()).toBeTruthy();
      const body = await mesaResponse.json();
      expect(body.ambienteId ?? body.ambiente?.id).toBe(ambiente.id);
      return body as { id: string };
    });

    const comandaResponse = await stage('fixture.create-comanda', () => request.post(`${apiUrl}/comandas`, {
      headers, data: { mesaId: mesa.id }, timeout: 15_000,
    }));
    http.push({ operation: 'fixture.create-comanda', status: comandaResponse.status() });
    const comanda = await stage('fixture.validate-comanda', async () => {
      expect(comandaResponse.ok()).toBeTruthy();
      const body = await comandaResponse.json();
      expect(body.id).toBeTruthy();
      return body as { id: string };
    });

    const productResponse = await stage('fixture.create-product', () => request.post(`${apiUrl}/produtos`, {
      headers, multipart: {
        nome: productName, descricao: 'Produto sintetico da validacao focal de cozinha', preco: '12.50',
        categoria: 'E2E', ambienteId: ambiente.id,
      }, timeout: 15_000,
    }));
    http.push({ operation: 'fixture.create-product', status: productResponse.status() });
    const produto = await stage('fixture.validate-product', async () => {
      expect(productResponse.ok()).toBeTruthy();
      const body = await productResponse.json();
      expect(body.id).toBeTruthy();
      expect(body.ambienteId ?? body.ambiente?.id).toBe(ambiente.id);
      return body as { id: string };
    });

    const orderResponse = await stage('fixture.create-order-by-api', () => request.post(`${apiUrl}/pedidos`, {
      headers, data: { comandaId: comanda.id, itens: [{ produtoId: produto.id, quantidade: 1 }] }, timeout: 15_000,
    }));
    http.push({ operation: 'fixture.create-order-by-api', status: orderResponse.status() });
    await stage('fixture.validate-order-api-response', async () => expect(orderResponse.status()).toBe(201));
    const readItem = async () => {
      const response = await request.get(`${apiUrl}/comandas/${comanda.id}`, { headers, timeout: 8_000 });
      http.push({ operation: 'fixture.read-item-state', status: response.status() });
      expect(response.ok()).toBeTruthy();
      const body = await response.json() as PersistedComanda;
      const item = body.pedidos?.flatMap((pedido) => pedido.itens ?? []).find((row) => row.produto?.id === produto.id);
      expect(item?.id).toBeTruthy();
      return item!;
    };
    const item = await stage('fixture.validate-item-before-kitchen', () => readItem());
    observations.push({ phase: 'before-kitchen', itemStatus: item.status ?? 'missing', quantity: item.quantidade ?? 0, environmentType: ambiente.tipo });
    expect(item.status).toBe('FEITO');
    expect(item.quantidade).toBe(1);

    context = await stage('browser.create-kitchen-context', () => browser.newContext());
    const page = await stage('browser.create-kitchen-page', () => context!.newPage());
    page.setDefaultTimeout(10_000);
    page.setDefaultNavigationTimeout(15_000);
    await stage('cozinha.login-e-validar-cargo', async () => {
      await loginAsCozinheiro(page);
      const session = await page.evaluate(() => {
        const token = sessionStorage.getItem('access_token');
        const payload = token?.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/');
        if (!payload) return { tokenPresent: false, cargo: 'missing' };
        const claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '='))) as Record<string, unknown>;
        return { tokenPresent: true, cargo: typeof claims.cargo === 'string' ? claims.cargo : 'missing' };
      });
      observations.push({ phase: 'kitchen-session', tokenPresent: session.tokenPresent, cargo: session.cargo });
      expect(session.tokenPresent).toBe(true);
      expect(session.cargo).toBe('COZINHEIRO');
    }, 20_000);
    await stage('cozinha.abrir-pedidos-do-ambiente', () => page.goto(`/dashboard/operacional/${ambiente.id}`), 20_000);
    const cookiePreferences = page.getByRole('dialog', { name: 'Preferências de cookies' });
    await operation('cozinha.recusar-cookies-nao-essenciais', () =>
      cookiePreferences.getByRole('button', { name: 'Recusar não essenciais', exact: true }).click());
    await operation('cozinha.clicar-check-in', () => page.getByRole('button', { name: 'Fazer Check-in', exact: true }).click());
    await operation('cozinha.confirmar-check-in-ativo', () => expect(page.getByText('Ativo', { exact: true })).toBeVisible());
    const kitchenCard = page.getByText(`Mesa ${mesaNumero}`, { exact: true }).locator('xpath=../..');
    await operation('cozinha.confirmar-mesa-no-ambiente-preparo', () => expect(kitchenCard).toBeVisible());
    const kitchenItem = kitchenCard.getByText(productName, { exact: true }).locator('xpath=../..');
    await operation('cozinha.confirmar-item-feito-visivel', async () => {
      const visible = await kitchenItem.isVisible().catch(() => false);
      observations.push({ phase: 'item-feito-render', visible });
      expect(visible).toBe(true);
    });

    const statusPath = `/pedidos/item/${item.id}/status`;
    const nextStatusResponse = () => page.waitForResponse((response) =>
      response.url().endsWith(statusPath) && response.request().method() === 'PATCH', { timeout: 10_000 });
    const preparingResponsePromise = nextStatusResponse();
    const preparingButton = kitchenItem.getByRole('button', { name: 'Em Preparo', exact: true });
    await operation('cozinha.rolar-botao-em-preparo-para-viewport', () => preparingButton.scrollIntoViewIfNeeded());
    const pointerTarget = await operation('cozinha.detectar-ponto-hit-test-em-preparo', () =>
      preparingButton.evaluate((button) => {
        const bounds = button.getBoundingClientRect();
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        const targetInViewport = bounds.width > 0 && bounds.height > 0 &&
          bounds.right > 0 && bounds.bottom > 0 &&
          bounds.left < viewport.width && bounds.top < viewport.height;
        const fractions = [0.5, 0.25, 0.75];
        let blockingElementTag = 'none';
        for (const yFraction of fractions) {
          for (const xFraction of fractions) {
            const x = bounds.left + bounds.width * xFraction;
            const y = bounds.top + bounds.height * yFraction;
            if (x < 0 || y < 0 || x >= viewport.width || y >= viewport.height) continue;
            const hit = document.elementFromPoint(x, y);
            if (hit && (hit === button || button.contains(hit))) {
              return {
                point: { x: Math.round(x - bounds.left), y: Math.round(y - bounds.top) },
                targetInViewport,
                blockingElementTag: 'none',
              };
            }
            if (hit) blockingElementTag = hit.tagName.toLowerCase();
          }
        }
        return { point: null, targetInViewport, blockingElementTag };
      }));
    observations.push({
      phase: 'prepare-button-hit-test',
      targetInViewport: pointerTarget.targetInViewport,
      pointFound: pointerTarget.point !== null,
      blockingElementTag: pointerTarget.blockingElementTag,
    });
    await operation('cozinha.validar-botao-em-preparo-na-viewport', async () => expect(pointerTarget.targetInViewport).toBe(true));
    await operation('cozinha.validar-ponto-hit-test-em-preparo', async () => expect(pointerTarget.point).not.toBeNull());
    await operation('cozinha.marcar-em-preparo', () => preparingButton.click({ position: { x: pointerTarget.point!.x, y: pointerTarget.point!.y } }));
    const preparingResponse = await operation('cozinha.aguardar-http-em-preparo', () => preparingResponsePromise);
    http.push({ operation: 'cozinha.marcar-em-preparo', status: preparingResponse.status() });
    observations.push({ phase: 'em-preparo-http', status: preparingResponse.status() });
    await operation('cozinha.validar-http-em-preparo', async () => expect(preparingResponse.ok()).toBeTruthy());
    const itemEmPreparo = page.getByRole('heading', { name: 'Em Preparo', exact: true }).locator('..')
      .getByText(productName, { exact: true }).locator('xpath=../..');
    await operation('cozinha.confirmar-render-em-preparo', () => expect(itemEmPreparo.getByRole('button', { name: 'Pronto', exact: true })).toBeVisible());
    const persistedPreparingItem = await readItem();
    observations.push({ phase: 'persisted-em-preparo', itemStatus: persistedPreparingItem.status ?? 'missing' });
    expect(persistedPreparingItem.status).toBe('EM_PREPARO');

    const readyResponsePromise = nextStatusResponse();
    await operation('cozinha.marcar-pronto', () => itemEmPreparo.getByRole('button', { name: 'Pronto', exact: true }).click());
    const readyResponse = await operation('cozinha.aguardar-http-pronto', () => readyResponsePromise);
    http.push({ operation: 'cozinha.marcar-pronto', status: readyResponse.status() });
    observations.push({ phase: 'pronto-http', status: readyResponse.status() });
    await operation('cozinha.validar-http-pronto', async () => expect(readyResponse.ok()).toBeTruthy());
    const itemPronto = page.getByRole('heading', { name: 'Pronto', exact: true }).locator('..')
      .getByText(productName, { exact: true }).locator('xpath=../..');
    await operation('cozinha.confirmar-render-disponivel-para-retirada', async () => {
      const renderedText = await itemPronto.innerText();
      const availableForPickup = renderedText.includes('Disponível para retirada');
      observations.push({ phase: 'pronto-render', availableForPickup });
      expect(availableForPickup).toBe(true);
    });
    const persistedReadyItem = await readItem();
    observations.push({ phase: 'persisted-pronto', itemStatus: persistedReadyItem.status ?? 'missing' });
    expect(persistedReadyItem.status).toBe('PRONTO');
  } catch (error) {
    originalFailure = error;
    recordFailure(currentStage, currentOperation, error);
  } finally {
    if (context) {
      const progress = startMilestone('cleanup.close-kitchen-context');
      try {
        await test.step('cleanup.close-kitchen-context', () => context!.close(), { timeout: 5_000 });
        progress.pass();
      } catch {
        progress.fail();
        cleanupFailures.push('cleanup_close_failed');
      }
    }
    if (originalFailure || cleanupFailures.length > 0) {
      try { await writeFailure(); } catch { /* Preserve the original test result. */ }
    }
  }
  if (originalFailure) throw originalFailure;
  if (cleanupFailures.length > 0) throw new Error('Kitchen test context cleanup failed; see sanitized milestone artifact.');
});

