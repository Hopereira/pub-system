import { expect, test } from '@playwright/test';
import {
  loginAsAdmin,
  loginAsBartender,
  loginAsCaixa,
  loginAsCozinheiro,
  loginAsGarcom,
  loginAsGerente,
} from '../helpers/personas';

/**
 * Hosted authenticated role-entry evidence.
 * This proves real login and role routing against the disposable CI API/database.
 * Transactional UI assertions are intentionally not inferred from screen access.
 */
test.describe('Authenticated role entry', () => {
  test('ADMIN enters the tenant dashboard', async ({ page }) => {
    await loginAsAdmin(page);
    await expect(page.getByRole('heading').first()).toBeVisible();
  });

  test('GERENTE enters the tenant dashboard', async ({ page }) => {
    await loginAsGerente(page);
    await expect(page.getByRole('heading').first()).toBeVisible();
  });

  test('GARCOM enters the waiter screen', async ({ page }) => {
    await loginAsGarcom(page);
    await expect(page.getByRole('heading').first()).toBeVisible();
  });

  test('COZINHEIRO enters the kitchen screen', async ({ page }) => {
    await loginAsCozinheiro(page);
    await expect(page.getByRole('heading').first()).toBeVisible();
  });

  test('BARTENDER enters the preparation screen', async ({ page }) => {
    await loginAsBartender(page);
    await expect(page.getByRole('heading').first()).toBeVisible();
  });

  test('CAIXA enters the cashier screen', async ({ page }) => {
    await loginAsCaixa(page);
    await expect(page.getByRole('heading').first()).toBeVisible();
  });
});
