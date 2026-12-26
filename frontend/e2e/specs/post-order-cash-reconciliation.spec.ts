import { expect, test } from '@playwright/test';
import { loginAsCaixa, loginAsCozinheiro, loginAsGarcom } from '../helpers/personas';

type PersistedItem = {
  produto?: { id?: string };
  status?: string;
  quantidade?: number;
};

type PersistedPedido = { itens?: PersistedItem[] };

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

/**
 * Synthetic hosted UI journey from waiter product entry through kitchen,
 * delivery, cashier comanda closure, and zero-difference cash reconciliation.
 * PIX here is only the restaurant's recorded tender; this flow calls no PSP.
 */
test('GARCOM → preparo → entrega → CAIXA fecha e concilia a comanda', async ({ browser, page, request }) => {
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
  try {
    await loginAsGarcom(page);
    await page.getByRole('button', { name: 'Fazer Check-in', exact: true }).click();
    await expect(page.getByText('Ativo', { exact: true })).toBeVisible();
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

    const cozinhaPage = await cozinhaContext.newPage();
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

    await page.goto('/dashboard/operacional/pedidos-prontos');
    const retirar = page.getByRole('button', { name: 'Retirar da cozinha', exact: true });
    await expect(retirar).toBeVisible();
    await retirar.click();
    const entregar = page.getByRole('button', { name: 'Entregar ao cliente', exact: true });
    await expect(entregar).toBeVisible();
    await entregar.click();
    await expect(page.getByText('ENTREGUE', { exact: true })).toBeVisible();

    const caixaPage = await caixaContext.newPage();
    await loginAsCaixa(caixaPage);
    await caixaPage.getByRole('button', { name: 'Fazer Check-in', exact: true }).click();
    await expect(caixaPage.getByText('Ativo', { exact: true })).toBeVisible();
    await caixaPage.getByRole('button', { name: 'Abrir Caixa', exact: true }).click();
    const aberturaDialog = caixaPage.getByRole('dialog');
    await expect(aberturaDialog.getByRole('heading', { name: 'Abertura de Caixa' })).toBeVisible();
    await aberturaDialog.getByLabel(/Valor Inicial em Dinheiro/).fill('0.00');
    const aberturaResponsePromise = caixaPage.waitForResponse((response) =>
      response.url().endsWith('/caixa/abertura') && response.request().method() === 'POST',
    );
    await aberturaDialog.getByRole('button', { name: 'Abrir Caixa', exact: true }).click();
    const aberturaResponse = await aberturaResponsePromise;
    expect(aberturaResponse.ok()).toBeTruthy();
    const abertura = await aberturaResponse.json();
    expect(abertura.id).toBeTruthy();

    await caixaPage.goto(`/dashboard/comandas/${comanda.id}`);
    const fecharComanda = caixaPage.getByRole('button', { name: 'Confirmar Pagamento e Fechar Comanda', exact: true });
    await expect(fecharComanda).toBeEnabled();
    await fecharComanda.click();
    const pagamentoDialog = caixaPage.getByRole('dialog');
    await pagamentoDialog.getByLabel('PIX', { exact: true }).click();
    const fecharComandaResponsePromise = caixaPage.waitForResponse((response) =>
      response.url().endsWith(`/comandas/${comanda.id}/fechar`) && response.request().method() === 'PATCH',
    );
    await pagamentoDialog.getByRole('button', { name: 'Confirmar Pagamento', exact: true }).click();
    const fecharComandaResponse = await fecharComandaResponsePromise;
    expect(fecharComandaResponse.ok()).toBeTruthy();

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

    await caixaPage.goto('/caixa');
    await caixaPage.getByRole('button', { name: 'Fechar Caixa', exact: true }).click();
    const fechamentoDialog = caixaPage.getByRole('dialog');
    await expect(fechamentoDialog.getByRole('heading', { name: 'Fechamento de Caixa' })).toBeVisible();
    await fechamentoDialog.getByRole('button', { name: 'Preencher Valores Automaticamente', exact: true }).click();
    const fechamentoResponsePromise = caixaPage.waitForResponse((response) =>
      response.url().endsWith('/caixa/fechamento') && response.request().method() === 'POST',
    );
    await fechamentoDialog.getByRole('button', { name: 'Fechar Caixa', exact: true }).click();
    const fechamentoResponse = await fechamentoResponsePromise;
    expect(fechamentoResponse.ok()).toBeTruthy();
    const fechamento = await fechamentoResponse.json();
    expect(Number(fechamento.diferencaTotal)).toBe(0);
    expect(fechamento.aberturaCaixaId).toBe(abertura.id);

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
  } finally {
    await cozinhaContext.close();
    await caixaContext.close();
  }
});
