import { test, expect, Browser } from '@playwright/test';
import { loginAsAdmin, loginAsSuperAdmin, logout } from './helpers/personas';

/**
 * Auth — Smoke Tests @smoke
 * Cobertura: login, logout, rota protegida, credencial inválida
 */
test.describe('Auth — Smoke', () => {
  test('@smoke página de login carrega', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByLabel(/e-?mail/i)).toBeVisible();
    await expect(page.getByLabel(/senha/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /entrar|login/i })).toBeVisible();
  });

  test('@smoke credencial inválida mostra mensagem amigável', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel(/e-?mail/i).fill('invalido@naoexiste.com');
    await page.getByLabel(/senha/i).fill('senhaerrada123');
    await page.getByRole('button', { name: /entrar|login/i }).click();
    await expect(
      page.getByText(/credenciais|inválid|incorret|erro|não encontrado/i),
    ).toBeVisible({ timeout: 8_000 });
    // Confirma que continua na página de login
    await expect(page).toHaveURL(/\/login/, { timeout: 3_000 });
  });

  test('@smoke rota protegida redireciona para login sem autenticação', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/, { timeout: 8_000 });
  });

  test('@smoke rota super-admin redireciona para login sem autenticação', async ({ page }) => {
    await page.goto('/super-admin');
    await expect(page).toHaveURL(/\/login/, { timeout: 8_000 });
  });
});

/**
 * Auth — Login por persona
 * Valida redirecionamento correto por cargo após login.
 * Depende de variáveis E2E_*_EMAIL/PASSWORD.
 */
test.describe('Auth — Login por persona', () => {
  test.skip(
    !process.env.E2E_ADMIN_EMAIL,
    'Pulado: E2E_ADMIN_EMAIL não definido — configurar .env.e2e',
  );

  test('Admin → redireciona para /dashboard', async ({ page }) => {
    await loginAsAdmin(page);
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });
  });

  test('Super Admin → redireciona para /super-admin', async ({ page }) => {
    test.skip(!process.env.E2E_SUPERADMIN_EMAIL, 'Pulado: E2E_SUPERADMIN_EMAIL não definido');
    await loginAsSuperAdmin(page);
    await expect(page).toHaveURL(/\/super-admin/, { timeout: 10_000 });
  });

  test('Admin pode fazer logout e voltar para /login', async ({ page }) => {
    await loginAsAdmin(page);
    await logout(page);
    await expect(page).toHaveURL(/\/login/, { timeout: 8_000 });
  });

  test('após logout, rota protegida redireciona para login', async ({ page }) => {
    await loginAsAdmin(page);
    await logout(page);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/, { timeout: 8_000 });
  });
});

/**
 * Auth Multi-aba — CRÍTICO
 *
 * Valida que sessionStorage['access_token'] é isolado por aba.
 * Garante não-regressão do bug histórico onde login em aba 2
 * sobrescrevia a identidade da aba 1.
 *
 * Arquitetura: cada aba tem seu próprio sessionStorage —
 * tokens em memória React não são compartilhados entre abas.
 */
test.describe('Auth — Multi-aba (isolamento por aba)', () => {
  test.skip(
    !process.env.E2E_ADMIN_EMAIL || !process.env.E2E_GARCOM_EMAIL,
    'Pulado: credenciais de Admin e Garçom não definidas',
  );

  test('aba Admin e aba Garçom mantêm sessões independentes', async ({ browser }: { browser: Browser }) => {
    // Aba 1: Admin
    const ctxAdmin = await browser.newContext();
    const pageAdmin = await ctxAdmin.newPage();
    await loginAsAdmin(pageAdmin);
    const tokenAdmin = await pageAdmin.evaluate(() => sessionStorage.getItem('access_token'));
    expect(tokenAdmin, 'Aba Admin deve ter access_token no sessionStorage').toBeTruthy();

    // Aba 2: Garçom (contexto separado = sessionStorage separado)
    const ctxGarcom = await browser.newContext();
    const pageGarcom = await ctxGarcom.newPage();
    const { loginAsGarcom } = await import('./helpers/personas');
    await loginAsGarcom(pageGarcom);
    const tokenGarcom = await pageGarcom.evaluate(() => sessionStorage.getItem('access_token'));
    expect(tokenGarcom, 'Aba Garçom deve ter access_token no sessionStorage').toBeTruthy();

    // Volta para aba Admin: token não deve ter mudado
    const tokenAdminAfter = await pageAdmin.evaluate(() => sessionStorage.getItem('access_token'));
    expect(tokenAdminAfter).toBe(tokenAdmin);

    // Tokens devem ser diferentes (usuários diferentes)
    expect(tokenAdmin).not.toBe(tokenGarcom);

    // Aba Admin ainda está em /dashboard (não foi redirecionada para /login)
    await expect(pageAdmin).not.toHaveURL(/\/login/);

    await ctxAdmin.close();
    await ctxGarcom.close();
  });
});
