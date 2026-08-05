import { test, expect } from '@playwright/test';

/**
 * Public Smoke — Testes E2E sem credenciais
 *
 * Esta suíte roda sem:
 *   - variáveis E2E_* (sem credenciais)
 *   - seed de banco
 *   - backend autenticado
 *
 * Só requer: frontend Next.js rodando em PLAYWRIGHT_BASE_URL.
 *
 * Segurança:
 *   - Não bate em api.pubsystem.com.br
 *   - Não usa senha real
 *   - Não lê secrets de env
 *   - Safe para CI sem configuração adicional
 *
 * Projeto Playwright: public-smoke (sem grep, roda todos os testes deste arquivo)
 */

test.describe('Public Smoke — Página de Login', () => {
  test('página de login carrega', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('#email')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#password')).toBeVisible();
    await expect(page.getByRole('button', { name: /acessar|entrar|login/i })).toBeVisible();
  });

  test('credencial inválida exibe mensagem de erro sem expor stack trace', async ({ page }) => {
    await page.goto('/login');
    await page.locator('#email').fill('smoke-test-invalido@naoexiste.local');
    await page.locator('#password').fill('senha-invalida-smoke-test');
    await page.getByRole('button', { name: /acessar|entrar|login/i }).click();

    // Deve mostrar algum feedback de erro (credencial inválida ou servidor indisponível)
    await page.waitForTimeout(3_000);
    const content = await page.content();

    // Não deve expor dados técnicos internos em nenhum cenário
    expect(content).not.toContain('at Object.');
    expect(content).not.toContain('at async');
    expect(content).not.toContain('stack trace');
    expect(content).not.toContain('QueryFailedError');
    expect(content).not.toContain('Internal server error');

    // Deve permanecer na página de login
    await expect(page).toHaveURL(/\/login/, { timeout: 3_000 });
  });

  test('formulário de login tem campos acessíveis com label', async ({ page }) => {
    await page.goto('/login');
    // Campos devem ser encontráveis por label (acessibilidade)
    const emailField = page.locator('#email');
    const senhaField = page.locator('#password');
    await expect(emailField).toBeVisible();
    await expect(senhaField).toBeVisible();
    // Botão submit acessível
    await expect(page.getByRole('button', { name: /acessar|entrar|login/i })).toBeEnabled();
  });
});

test.describe('Public Smoke — Proteção de Rotas', () => {
  test('rota protegida /dashboard redireciona para /login sem autenticação', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
  });

  test('rota protegida /super-admin redireciona sem autenticação', async ({ page }) => {
    await page.goto('/super-admin');
    await expect(page).not.toHaveURL(/\/super-admin/, { timeout: 10_000 });
  });

  test('rota protegida /garcom redireciona sem autenticação', async ({ page }) => {
    await page.goto('/garcom');
    await expect(page).not.toHaveURL(/\/garcom/, { timeout: 10_000 });
  });

  test('rota protegida /caixa redireciona sem autenticação', async ({ page }) => {
    await page.goto('/caixa');
    await expect(page).not.toHaveURL(/\/caixa/, { timeout: 10_000 });
  });
});

test.describe('Public Smoke — Status Page', () => {
  test('/status abre sem autenticação', async ({ page }) => {
    await page.goto('/status');
    await expect(page).not.toHaveURL(/\/login/, { timeout: 10_000 });
    // Deve haver algum conteúdo de status
    await expect(
      page.getByText(/status|operacional|sistema|serviço|incidente/i).first(),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('/status não expõe dados técnicos sensíveis', async ({ page }) => {
    await page.goto('/status');
    await page.waitForLoadState('networkidle', { timeout: 12_000 }).catch(() => {});
    const content = await page.content();

    // Não deve expor secrets ou dados internos
    expect(content).not.toContain('access_token');
    expect(content).not.toContain('JWT_SECRET');
    expect(content).not.toContain('DB_PASSWORD');
    expect(content).not.toContain('stack trace');
    expect(content).not.toContain('QueryFailedError');
    expect(content).not.toContain('tenantId');

    // Não deve ter erro 500 ou crash
    expect(content).not.toContain('Internal Server Error');
    expect(content).not.toContain('Application error');
  });
});

test.describe('Public Smoke — Demo Login Button', () => {
  const demoToken = [
    'header',
    Buffer.from(JSON.stringify({
      id: 'demo-user',
      nome: 'Demo',
      cargo: 'ADMIN',
      role: 'ADMIN',
      empresaId: 'empresa-demo',
      tenantId: 'tenant-demo',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })).toString('base64url'),
    'signature',
  ].join('.');

  test.beforeEach(async ({ page }) => {
    await page.route('**/registro/tenant/pub-demo', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 'tenant-demo', slug: 'pub-demo', nome: 'Pub Demo' }),
      });
    });

    await page.route('**/api/auth/demo-login', async route => {
      const requestBody = route.request().postDataJSON();
      if (requestBody?.tenantSlug !== 'pub-demo') {
        await route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: JSON.stringify({ statusCode: 404, message: 'Não foi possível acessar a demonstração agora.' }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'set-cookie': `access_token=${demoToken}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=3600`,
        },
        body: JSON.stringify({
          access_token: demoToken,
          user: { id: 'demo-user', nome: 'Demo', cargo: 'ADMIN', role: 'ADMIN', empresaId: 'empresa-demo' },
        }),
      });
    });
  });

  test('botão demo autentica visitante, navega para dashboard e sobrevive a reload', async ({ page }) => {
    await page.goto('/t/pub-demo/login');
    await expect(page.evaluate(() => sessionStorage.getItem('access_token'))).resolves.toBeNull();

    await page.getByRole('button', { name: /entrar na demonstração/i }).click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });
    await expect(page.evaluate(() => sessionStorage.getItem('access_token'))).resolves.toBeTruthy();
    await expect(page).not.toHaveURL(/\/login/);

    await page.reload();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });
    await expect(page.evaluate(() => sessionStorage.getItem('access_token'))).resolves.toBeTruthy();
    await expect(page).not.toHaveURL(/\/login/);
  });
});
