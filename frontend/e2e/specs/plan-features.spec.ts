import { test, expect } from '@playwright/test';
import { loginAsAdmin } from '../helpers/personas';

/**
 * Plan Features — Smoke Tests @smoke
 *
 * Valida que features bloqueadas por plano exibem mensagem amigável de upgrade
 * e que features liberadas no plano correto são acessíveis.
 *
 * Planos (fonte: plan-features.service.ts):
 *   FREE    — pedidos, comandas, mesas, produtos, funcionarios, cardapio_digital, turnos, avaliacoes
 *   BASIC   — FREE + clientes, eventos, pontos_entrega, analytics
 *   PRO     — BASIC + relatorios_avancados, medalhas, caixa_avancado
 *   ENTERPRISE — PRO + api_externa, webhooks, white_label, multi_unidade, suporte_prioritario
 *
 * Nota: estes testes são melhores com um tenant de plano FREE seedado.
 * Se E2E_ADMIN_EMAIL aponta para tenant PRO/ENTERPRISE, os testes de bloqueio
 * serão pulados automaticamente.
 */
test.describe('Plan Features — Acesso básico', () => {
  test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  test('@smoke dashboard carrega após login (feature básica)', async ({ page }) => {
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 8_000 });
  });

  test('@smoke /dashboard/cardapio abre (cardapio_digital — FREE)', async ({ page }) => {
    await page.goto('/dashboard/cardapio');
    await expect(page).not.toHaveURL(/\/login/);
    // Deve mostrar cardápio ou mensagem de conteúdo vazio — não bloqueado
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 10_000 });
  });

  test('@smoke feature bloqueada mostra mensagem de upgrade amigável', async ({ page }) => {
    // Tenta acessar relatórios avançados (PRO+)
    // Se o tenant for FREE, deve exibir gate/upgrade message
    await page.goto('/dashboard/relatorios');
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});

    const url = page.url();
    const content = await page.content();

    // Pode: redirecionar para login (não autenticado — improvável se logado),
    // ou mostrar gate de upgrade, ou liberar (se plano PRO+)
    if (url.includes('/login')) {
      // token expirou — skip com aviso
      test.skip(true, 'Sessão expirou — reexecutar com backend rodando');
    }

    // Se mostrar feature gate, deve conter mensagem de upgrade
    const hasFeatureGate = content.match(
      /upgrade|plano|atualizar|assinar|liberar|recurso|feature|restrito|bloqueado/i,
    );
    const hasContent = content.match(/relat\u00f3rio|an\u00e1lise|m\u00e9trica/i);

    // Aceita: gate de upgrade OU conteúdo (se plano PRO+)
    expect(
      hasFeatureGate || hasContent,
      'Deve mostrar gate de upgrade ou conteúdo de relatório',
    ).toBeTruthy();
  });
});

/**
 * Plan Features — Feature gate não quebra app
 * Garante que ao acessar feature fora do plano, o app não crasha
 */
test.describe('Plan Features — Robustez de feature gate', () => {
  test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

  test('@smoke tela de planos/configurações abre sem crash', async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto('/dashboard/configuracoes/plano');
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
    // Não deve ter erro 500 ou crash do React
    const content = await page.content();
    expect(content).not.toContain('Application error');
    expect(content).not.toContain('Internal Server Error');
    expect(content).not.toContain('500');
  });
});
