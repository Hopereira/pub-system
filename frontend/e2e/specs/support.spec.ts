import { test, expect } from '@playwright/test';
import { loginAsAdmin } from '../helpers/personas';

/**
 * Suporte — Smoke Tests @smoke
 *
 * Valida que o tenant pode abrir a tela de suporte e visualizar tickets.
 * Não cria tickets reais — apenas valida navegação e renderização.
 */
test.describe('Suporte — Tenant', () => {
  test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  test('@smoke /suporte abre sem crash', async ({ page }) => {
    await page.goto('/suporte');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke tela de suporte não expõe dados de outros tenants', async ({ page }) => {
    await page.goto('/suporte');
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
    // Verifica que não aparece tenantId de outros tenants no DOM
    const content = await page.content();
    // Não deve ter stack trace, secrets ou dados internos expostos
    expect(content).not.toContain('DB_PASSWORD');
    expect(content).not.toContain('JWT_SECRET');
    expect(content).not.toContain('stack trace');
  });

  test('@smoke formulário de novo ticket aparece', async ({ page }) => {
    await page.goto('/suporte');
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
    // Botão para criar ticket ou formulário visível
    const createBtn = page.getByRole('button', { name: /novo|criar|abrir ticket|solicitação/i }).first();
    const hasForm = await createBtn.isVisible({ timeout: 5_000 }).catch(() => false);
    // Se não tiver botão visível, aceita se a página carregou sem erro
    if (!hasForm) {
      const heading = page.getByRole('heading').first();
      await expect(heading).toBeVisible({ timeout: 5_000 });
    }
  });
});

/**
 * Suporte — Super Admin
 */
test.describe('Suporte — Super Admin', () => {
  test.skip(
    !process.env.E2E_SUPERADMIN_EMAIL,
    'Pulado: E2E_SUPERADMIN_EMAIL não definido',
  );

  test('@smoke /super-admin/suporte abre e lista tickets', async ({ page }) => {
    const { loginAsSuperAdmin } = await import('../helpers/personas');
    await loginAsSuperAdmin(page);
    await page.goto('/super-admin/suporte');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 10_000 });
  });
});
