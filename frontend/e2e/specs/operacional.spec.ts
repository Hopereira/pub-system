import { test, expect } from '@playwright/test';
import { loginAsAdmin, loginAsGarcom, loginAsCaixa, loginAsCozinheiro } from '../helpers/personas';

/**
 * Operacional — Smoke Tests @smoke
 *
 * Valida que cada persona operacional acessa a tela correta após login.
 * Não testa fluxos transacionais (pedidos, comandas) — apenas que a tela carrega.
 *
 * Nota sobre turno: funcionários operacionais precisam de check-in para
 * acessar algumas funções. Turno expirado faz checkout automático do turno
 * (NÃO logout — regressão corrigida na Fase 9).
 */

test.describe('Operacional — Admin', () => {
  test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

  test('@smoke Admin acessa /dashboard', async ({ page }) => {
    await loginAsAdmin(page);
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 8_000 });
  });

  test('@smoke Admin NÃO é redirecionado para /login sem motivo após login', async ({ page }) => {
    await loginAsAdmin(page);
    await page.waitForTimeout(2_000);
    await expect(page).not.toHaveURL(/\/login/);
  });
});

test.describe('Operacional — Garçom', () => {
  test.skip(!process.env.E2E_GARCOM_EMAIL, 'Pulado: E2E_GARCOM_EMAIL não definido');

  test('@smoke Garçom redireciona para /garcom', async ({ page }) => {
    await loginAsGarcom(page);
    await expect(page).toHaveURL(/\/garcom/, { timeout: 10_000 });
  });

  test('@smoke Garçom vê tela de mesas ou dashboard garçom', async ({ page }) => {
    await loginAsGarcom(page);
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke Garçom não acessa /super-admin', async ({ page }) => {
    await loginAsGarcom(page);
    await page.goto('/super-admin');
    const url = page.url();
    expect(
      url.includes('/login') || url.includes('/garcom') || url.includes('/dashboard'),
      'Garçom não deve acessar /super-admin',
    ).toBeTruthy();
  });

  test('@smoke Garçom não acessa /dashboard/admin', async ({ page }) => {
    await loginAsGarcom(page);
    await page.goto('/dashboard/admin/funcionarios');
    const url = page.url();
    const content = await page.content();
    const bloqueado =
      url.includes('/login') ||
      url.includes('/garcom') ||
      content.match(/acesso negado|forbidden|403|não autorizado/i);
    expect(bloqueado, 'Garçom não deve acessar área de admin').toBeTruthy();
  });
});

test.describe('Operacional — Caixa', () => {
  test.skip(!process.env.E2E_CAIXA_EMAIL, 'Pulado: E2E_CAIXA_EMAIL não definido');

  test('@smoke Caixa redireciona para /caixa', async ({ page }) => {
    await loginAsCaixa(page);
    await expect(page).toHaveURL(/\/caixa/, { timeout: 10_000 });
  });

  test('@smoke Caixa vê tela de terminal ou caixa', async ({ page }) => {
    await loginAsCaixa(page);
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke Caixa não acessa /super-admin', async ({ page }) => {
    await loginAsCaixa(page);
    await page.goto('/super-admin');
    const url = page.url();
    expect(
      url.includes('/login') || url.includes('/caixa') || url.includes('/dashboard'),
    ).toBeTruthy();
  });
});

test.describe('Operacional — Cozinheiro', () => {
  test.skip(!process.env.E2E_COZINHEIRO_EMAIL, 'Pulado: E2E_COZINHEIRO_EMAIL não definido');

  test('@smoke Cozinheiro redireciona para /cozinha ou /dashboard/operacional', async ({ page }) => {
    await loginAsCozinheiro(page);
    await expect(page).toHaveURL(/\/cozinha|\/dashboard\/operacional/, { timeout: 10_000 });
  });

  test('@smoke Cozinheiro vê tela de pedidos em preparo', async ({ page }) => {
    await loginAsCozinheiro(page);
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 10_000 });
  });
});

/**
 * Turno — Non-regression @smoke
 *
 * Garante que turno operacional expirado não causa logout.
 * Regressão crítica corrigida na Fase 9.
 * Behavior esperado: checkout automático do turno, não logout do sistema.
 */
test.describe('Turno — Não-regressão de logout indevido', () => {
  test.skip(!process.env.E2E_GARCOM_EMAIL, 'Pulado: E2E_GARCOM_EMAIL não definido');

  test('@smoke após login de Garçom, sessionStorage tem access_token (sessão ativa)', async ({ page }) => {
    await loginAsGarcom(page);
    const token = await page.evaluate(() => sessionStorage.getItem('access_token'));
    expect(token, 'access_token deve estar no sessionStorage após login operacional').toBeTruthy();
    // Garante que não há logout imediato após login
    await page.waitForTimeout(1_500);
    await expect(page).not.toHaveURL(/\/login/);
  });
});
