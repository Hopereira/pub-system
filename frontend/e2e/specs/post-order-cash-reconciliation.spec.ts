import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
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
};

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

  const loginResponse = await request.post(`${apiUrl}/auth/login`, {
    headers: { 'x-tenant-slug': tenantSlug! },
    data: { email: adminEmail!, senha: adminPassword! },
  });
  expect(loginResponse.ok()).toBeTruthy();
  const login = await loginResponse.json();
  expect(login.access_token).toBeTruthy();
  expect(login.tenant_id).toBeTruthy();

  const tenantHeaders = {
    Authorization: `Bearer ${login.access_token}`,
    'x-tenant-id': login.tenant_id,
  };
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const productName = `Produto E2E Fluxo Caixa ${suffix}`;
  const mesaNumero = 1_000 + Math.floor(Math.random() * 999_000);

  const ambienteResponse = await request.post(`${apiUrl}/ambientes`, {
    headers: tenantHeaders,
    data: { nome: `Ambiente E2E Fluxo ${suffix}`, tipo: 'PREPARO' },
  });
  expect(ambienteResponse.ok()).toBeTruthy();
  const ambiente = await ambienteResponse.json();

  const mesaResponse = await request.post(`${apiUrl}/mesas`, {
    headers: tenantHeaders,
    data: { numero: mesaNumero, ambienteId: ambiente.id },
  });
  expect(mesaResponse.ok()).toBeTruthy();
  const mesa = await mesaResponse.json();

  const comandaResponse = await request.post(`${apiUrl}/comandas`, {
    headers: tenantHeaders,
    data: { mesaId: mesa.id },
  });
  expect(comandaResponse.ok()).toBeTruthy();
  const comanda = await comandaResponse.json();
  expect(comanda.id).toBeTruthy();

  const produtoResponse = await request.post(`${apiUrl}/produtos`, {
    headers: tenantHeaders,
    multipart: {
      nome: productName,
      descricao: 'Produto sintético para jornada hospedada de caixa',
      preco: '12.50',
      categoria: 'E2E',
      ambienteId: ambiente.id,
    },
  });
  expect(produtoResponse.ok()).toBeTruthy();
  const produto = await produtoResponse.json();
  expect(produto.id).toBeTruthy();

  const cozinhaContext = await browser.newContext();
  const caixaContext = await browser.newContext();
  const journeyStartedAt = Date.now();
  const journeyMilestones: JourneyMilestone[] = [];
  let journeyFailed = false;
  const stage = async <T>(name: string, action: () => Promise<T>): Promise<T> => {
    const milestone: JourneyMilestone = {
      stage: name,
      status: 'started',
      elapsedSinceStartMs: Date.now() - journeyStartedAt,
    };
    journeyMilestones.push(milestone);
    try {
      const result = await test.step(name, action);
      milestone.status = 'passed';
      return result;
    } catch (error) {
      milestone.status = 'failed';
      throw error;
    }
  };
  try {
    await stage('garcom.login-check-in', async () => {
      await loginAsGarcom(page);
      await page.getByRole('button', { name: 'Fazer Check-in', exact: true }).click();
      await expect(page.getByText('Ativo', { exact: true })).toBeVisible();
    });
    await stage('garcom.adicionar-item', async () => {
      await page.goto(`/dashboard/comandas/${comanda.id}`);
      await expect(page.getByRole('heading', { name: `Comanda da Mesa ${mesaNumero}` })).toBeVisible();
      await page.locator('button.fixed.bottom-24').click();
      await expect(page.getByRole('heading', { name: 'Adicionar Itens ao Pedido' })).toBeVisible();
      await page.getByPlaceholder('Pesquisar produto...').fill(productName);
      const productOption = page.getByText(productName, { exact: true }).first();
      await expect(productOption).toBeVisible();
      await productOption.click();
      await page.getByRole('button', { name: /Adicionar 1 Iten/ }).click();
      await expect(page.getByRole('heading', { name: 'Adicionar Itens ao Pedido' })).toBeHidden();
      await expect(page.locator('li').filter({ hasText: productName })).toContainText(productName);
    });

    const cozinhaPage = await cozinhaContext.newPage();
    await stage('cozinha.preparar-e-marcar-pronto', async () => {
      await loginAsCozinheiro(cozinhaPage);
      await cozinhaPage.goto(`/dashboard/operacional/${ambiente.id}`);
      await cozinhaPage.getByRole('button', { name: 'Fazer Check-in', exact: true }).click();
      await expect(cozinhaPage.getByText('Ativo', { exact: true })).toBeVisible();
      const cozinhaItem = cozinhaPage.getByText(productName, { exact: true }).locator('xpath=../..');
      await expect(cozinhaItem).toBeVisible();
      await cozinhaItem.getByRole('button', { name: 'Em Preparo', exact: true }).click();

      const itemEmPreparo = cozinhaPage
        .getByRole('heading', { name: 'Em Preparo', exact: true })
        .locator('..')
        .getByText(productName, { exact: true })
        .locator('xpath=../..');
      await expect(itemEmPreparo.getByRole('button', { name: 'Pronto', exact: true })).toBeVisible();
      await itemEmPreparo.getByRole('button', { name: 'Pronto', exact: true }).click();

      const itemPronto = cozinhaPage
        .getByRole('heading', { name: 'Pronto', exact: true })
        .locator('..')
        .getByText(productName, { exact: true })
        .locator('xpath=../..');
      await expect(itemPronto).toContainText('Disponível para retirada');
    });

    await stage('garcom.retirar-e-entregar', async () => {
      await page.goto('/dashboard/operacional/pedidos-prontos');
      const retirar = page.getByRole('button', { name: 'Retirar da cozinha', exact: true });
      await expect(retirar).toBeVisible();
      await retirar.click();
      const entregar = page.getByRole('button', { name: 'Entregar ao cliente', exact: true });
      await expect(entregar).toBeVisible();
      await entregar.click();
      await expect(page.getByText('ENTREGUE', { exact: true })).toBeVisible();
    });

    const caixaPage = await caixaContext.newPage();
    await stage('caixa.login-e-check-in', async () => {
      await loginAsCaixa(caixaPage);
      await caixaPage.getByRole('button', { name: 'Fazer Check-in', exact: true }).click();
      await expect(caixaPage.getByText('Ativo', { exact: true })).toBeVisible();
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
    journeyFailed = true;
    throw error;
  } finally {
    const closeContext = async (name: string, close: () => Promise<void>) => {
      const milestone: JourneyMilestone = {
        stage: name,
        status: 'started',
        elapsedSinceStartMs: Date.now() - journeyStartedAt,
      };
      journeyMilestones.push(milestone);
      try {
        await close();
        milestone.status = 'passed';
      } catch (error) {
        milestone.status = 'failed';
        journeyFailed = true;
        throw error;
      }
    };
    try {
      await closeContext('cleanup.close-kitchen-context', () => cozinhaContext.close());
    } finally {
      try {
        await closeContext('cleanup.close-cash-context', () => caixaContext.close());
      } finally {
        if (journeyFailed) {
          await writeFile(
            testInfo.outputPath('sanitized-journey-progress.json'),
            JSON.stringify({ schemaVersion: 1, milestones: journeyMilestones }),
            'utf8',
          );
        }
      }
    }
  }
});
