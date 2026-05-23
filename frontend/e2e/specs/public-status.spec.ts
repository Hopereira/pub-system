import { test, expect } from '@playwright/test';

/**
 * Status Page Pública — Smoke Tests @smoke
 *
 * A rota /status é pública (sem autenticação).
 * Qualquer usuário pode acessar para ver o status da plataforma.
 */
test.describe('Status Page Pública', () => {
  test('@smoke /status abre sem login', async ({ page }) => {
    await page.goto('/status');
    // Não deve redirecionar para login
    await expect(page).not.toHaveURL(/\/login/);
    // Deve conter indicativo de status da plataforma
    await expect(
      page.getByText(/status|operacional|sistema|incidente|serviço/i),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke /status mostra título ou heading', async ({ page }) => {
    await page.goto('/status');
    const heading = page.getByRole('heading').first();
    await expect(heading).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke /status não expõe dados internos ou tokens', async ({ page }) => {
    await page.goto('/status');
    const content = await page.content();
    expect(content).not.toContain('access_token');
    expect(content).not.toContain('JWT_SECRET');
    expect(content).not.toContain('DB_PASSWORD');
    expect(content).not.toContain('stack trace');
  });
});
