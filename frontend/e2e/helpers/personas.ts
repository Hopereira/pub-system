import { Page, expect } from '@playwright/test';

/**
 * Helpers de persona para testes E2E.
 *
 * Regras de segurança:
 * - Nunca logar senhas em console ou trace
 * - Ler credenciais exclusivamente de variáveis de ambiente
 * - Não compartilhar estado entre personas incompatíveis
 * - sessionStorage['access_token'] é por aba — não sobrescreve outras abas
 */

function env(key: string, fallback?: string): string {
  const val = process.env[key] ?? fallback;
  if (!val) throw new Error(`[E2E] Variável de ambiente obrigatória ausente: ${key}`);
  return val;
}

async function loginWith(page: Page, email: string, password: string, tenantSlug?: string): Promise<void> {
  const loginPath = tenantSlug ? `/t/${encodeURIComponent(tenantSlug)}/login` : '/login';
  await page.goto(loginPath);
  await page.getByLabel(/e-?mail/i).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Acessar', exact: true }).click();
  // Aguarda sair da página de login
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

export async function loginAsSuperAdmin(page: Page): Promise<void> {
  await loginWith(
    page,
    env('E2E_SUPERADMIN_EMAIL', 'superadmin@e2e.local'),
    env('E2E_SUPERADMIN_PASSWORD', ''),
  );
  await expect(page).toHaveURL(/\/super-admin/, { timeout: 10_000 });
}

export async function loginAsAdmin(page: Page): Promise<void> {
  await loginWith(
    page,
    env('E2E_ADMIN_EMAIL', 'admin@e2e-demo.local'),
    env('E2E_ADMIN_PASSWORD', ''),
    env('E2E_TENANT_SLUG'),
  );
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });
}

export async function loginAsGerente(page: Page): Promise<void> {
  await loginWith(
    page,
    env('E2E_GERENTE_EMAIL'),
    env('E2E_GERENTE_PASSWORD'),
    env('E2E_TENANT_SLUG'),
  );
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });
}

export async function loginAsGarcom(page: Page): Promise<void> {
  await loginWith(
    page,
    env('E2E_GARCOM_EMAIL', 'garcom@e2e-demo.local'),
    env('E2E_GARCOM_PASSWORD', ''),
    env('E2E_TENANT_SLUG'),
  );
  await expect(page).toHaveURL(/\/garcom/, { timeout: 10_000 });
}

export async function loginAsBartender(page: Page): Promise<void> {
  await loginWith(
    page,
    env('E2E_BARTENDER_EMAIL'),
    env('E2E_BARTENDER_PASSWORD'),
    env('E2E_TENANT_SLUG'),
  );
  await expect(page).toHaveURL(/\/cozinha/, { timeout: 10_000 });
}

export async function loginAsCaixa(page: Page): Promise<void> {
  await loginWith(
    page,
    env('E2E_CAIXA_EMAIL', 'caixa@e2e-demo.local'),
    env('E2E_CAIXA_PASSWORD', ''),
    env('E2E_TENANT_SLUG'),
  );
  await expect(page).toHaveURL(/\/caixa/, { timeout: 10_000 });
}

export async function loginAsCozinheiro(page: Page): Promise<void> {
  await loginWith(
    page,
    env('E2E_COZINHEIRO_EMAIL', 'cozinheiro@e2e-demo.local'),
    env('E2E_COZINHEIRO_PASSWORD', ''),
    env('E2E_TENANT_SLUG'),
  );
  await expect(page).toHaveURL(/\/cozinha|\/dashboard\/operacional/, { timeout: 10_000 });
}

export async function logout(page: Page): Promise<void> {
  // Tenta botão de logout direto ou via menu de usuário
  const logoutBtn = page.getByRole('button', { name: /sair|logout/i });
  if (await logoutBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await logoutBtn.click();
  } else {
    const userMenu = page.getByRole('button', { name: /menu|usuário|perfil|conta/i }).first();
    if (await userMenu.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await userMenu.click();
      await page.getByRole('menuitem', { name: /sair|logout/i }).click();
    }
  }
  await expect(page).toHaveURL(/\/login/, { timeout: 8_000 });
}
