import { expect, test } from '@playwright/test';
import { loginAsGarcom } from '../helpers/personas';

type PersistedItem = {
  produto?: { id?: string };
  quantidade?: number;
  status?: string;
  precoUnitario?: number | string;
};

type PersistedPedido = {
  itens?: PersistedItem[];
  total?: number | string;
};

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('GARCOM adiciona produto à comanda e o pedido persiste', async ({ page, request }) => {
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
  const suffix = Date.now().toString();
  const productName = `Produto E2E Comercial ${suffix}`;
  const mesaNumero = 1000 + Math.floor(Math.random() * 999_000);

  const ambienteResponse = await request.post(`${apiUrl}/ambientes`, {
    headers: tenantHeaders,
    data: { nome: `Ambiente E2E Comercial ${suffix}`, tipo: 'PREPARO' },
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
      descricao: 'Produto sintético para jornada E2E',
      preco: '12.50',
      categoria: 'E2E',
      ambienteId: ambiente.id,
    },
  });
  expect(produtoResponse.ok()).toBeTruthy();
  const produto = await produtoResponse.json();
  expect(produto.id).toBeTruthy();

  await loginAsGarcom(page);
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
  const renderedOrderItem = page.locator('li').filter({ hasText: productName });
  await expect(renderedOrderItem).toHaveCount(1);
  await expect(renderedOrderItem).toContainText(productName);
  await expect(renderedOrderItem).toContainText(/1\s*x/i);

  const persistedResponse = await request.get(`${apiUrl}/comandas/${comanda.id}`, {
    headers: tenantHeaders,
  });
  expect(persistedResponse.ok()).toBeTruthy();
  const persistedComanda = await persistedResponse.json();
  const persistedPedido = persistedComanda.pedidos?.find((pedido: PersistedPedido) =>
    pedido.itens?.some((item) => item.produto?.id === produto.id),
  );
  expect(persistedPedido).toBeTruthy();
  const persistedItem = persistedPedido?.itens?.find((item: PersistedItem) => item.produto?.id === produto.id);
  expect(persistedItem).toBeTruthy();
  expect(persistedItem?.quantidade).toBe(1);
  expect(persistedItem?.status).toBe('FEITO');
  expect(Number(persistedItem?.precoUnitario)).toBe(12.5);
  expect(Number(persistedPedido?.total)).toBe(12.5);
});
