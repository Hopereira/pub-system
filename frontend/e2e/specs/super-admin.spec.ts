import { test, expect } from '@playwright/test';
import { loginAsSuperAdmin } from '../helpers/personas';

/**
 * Super Admin — Smoke Tests @smoke
 *
 * Pré-requisito: E2E_SUPERADMIN_EMAIL e E2E_SUPERADMIN_PASSWORD definidos.
 * Super Admin criado via POST /setup/super-admin (ENABLE_SETUP=true no ambiente de teste).
 *
 * Rotas validadas:
 *   /super-admin              — dashboard principal
 *   /super-admin/tenants      — gestão de tenants
 *   /super-admin/notificacoes — alertas automáticos (Fase 10)
 *   /super-admin/incidentes   — incidentes e status page
 *   /super-admin/backups      — monitor de backups
 *   /super-admin/leads        — leads comerciais
 *   /super-admin/suporte      — tickets de suporte
 */

test.describe('Super Admin — Smoke', () => {
  test.skip(
    !process.env.E2E_SUPERADMIN_EMAIL,
    'Pulado: E2E_SUPERADMIN_EMAIL não definido — configurar .env.e2e',
  );

  test.beforeEach(async ({ page }) => {
    await loginAsSuperAdmin(page);
  });

  test('@smoke dashboard super-admin carrega', async ({ page }) => {
    await expect(page).toHaveURL(/\/super-admin/, { timeout: 10_000 });
    // Deve haver algum conteúdo de gestão de plataforma
    await expect(
      page.getByText(/tenant|plataforma|painel|dashboard|sistema/i),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke /super-admin/tenants abre e lista tenants', async ({ page }) => {
    await page.goto('/super-admin/tenants');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(
      page.getByText(/tenant|estabelecimento|empresa/i).first(),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke /super-admin/notificacoes abre', async ({ page }) => {
    await page.goto('/super-admin/notificacoes');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(
      page.getByText(/notifica|alerta/i).first(),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke /super-admin/incidentes abre', async ({ page }) => {
    await page.goto('/super-admin/incidentes');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke /super-admin/backups abre', async ({ page }) => {
    await page.goto('/super-admin/backups');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke /super-admin/leads abre', async ({ page }) => {
    await page.goto('/super-admin/leads');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke /super-admin/suporte abre', async ({ page }) => {
    await page.goto('/super-admin/suporte');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 10_000 });
  });
});

/**
 * Super Admin — Acesso negado a tenant sem Super Admin
 */
test.describe('Super Admin — Isolamento de acesso', () => {
  test.skip(
    !process.env.E2E_ADMIN_EMAIL,
    'Pulado: E2E_ADMIN_EMAIL não definido',
  );

  test('Admin de tenant não acessa rotas /super-admin', async ({ page }) => {
    const { loginAsAdmin } = await import('../helpers/personas');
    await loginAsAdmin(page);
    await page.goto('/super-admin/tenants');
    // Deve redirecionar para /login ou mostrar 403/acesso negado
    const url = page.url();
    const content = await page.content();
    const bloqueado =
      url.includes('/login') ||
      url.includes('/dashboard') ||
      content.match(/acesso negado|forbidden|403|não autorizado/i);
    expect(bloqueado, 'Admin de tenant não deve acessar /super-admin/tenants').toBeTruthy();
  });
});
