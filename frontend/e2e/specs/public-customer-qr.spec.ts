import { expect, test } from '@playwright/test';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

/**
 * Public customer QR entry using the existing create-public-comanda route and
 * short-lived capability returned by that route. The API calls only provision
 * disposable test records; the browser opens the unauthenticated customer URL.
 */
test('CLIENTE abre a comanda pelo QR sem sessão autenticada', async ({ browser, request }) => {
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
  const ambienteResponse = await request.post(`${apiUrl}/ambientes`, {
    headers: tenantHeaders,
    data: { nome: 'Ambiente Playwright QR', tipo: 'PREPARO' },
  });
  expect(ambienteResponse.ok()).toBeTruthy();
  const ambiente = await ambienteResponse.json();

  const mesaResponse = await request.post(`${apiUrl}/mesas`, {
    headers: tenantHeaders,
    data: { numero: 991, ambienteId: ambiente.id },
  });
  expect(mesaResponse.ok()).toBeTruthy();
  const mesa = await mesaResponse.json();

  const comandaResponse = await request.post(`${apiUrl}/comandas/public`, {
    data: { mesaId: mesa.id },
  });
  expect(comandaResponse.ok()).toBeTruthy();
  const publicComanda = await comandaResponse.json();
  expect(publicComanda.comanda?.id).toBeTruthy();
  expect(publicComanda.publicAccessToken).toBeTruthy();

  const customerContext = await browser.newContext();
  try {
    const customerPage = await customerContext.newPage();
    await customerPage.goto(
      `/acesso-cliente/${publicComanda.comanda.id}#cap=${encodeURIComponent(publicComanda.publicAccessToken)}`,
    );

    await expect(customerPage.getByText('Sua Comanda - Mesa 991')).toBeVisible({ timeout: 15_000 });
    const capabilityFragmentRemoved = await customerPage.evaluate(() => window.location.hash === '');
    expect(capabilityFragmentRemoved).toBe(true);
  } finally {
    await customerContext.close();
  }
});
