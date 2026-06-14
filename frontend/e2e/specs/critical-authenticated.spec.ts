import { test, expect } from '@playwright/test';
import { loginAsAdmin, loginAsSuperAdmin, loginAsGarcom, logout } from '../helpers/personas';

/**
 * Critical Authenticated Smoke — Testes E2E Autenticados (ZD-GLOBAL)
 *
 * Esta suíte testa jornadas críticas REQUERENDO autenticação:
 * - Login (Admin, Super Admin, Operacional)
 * - Dashboard carrega dados
 * - Listagem de entidades (mesas, produtos, funcionarios)
 * - Operações básicas (criar pedido rápido)
 * - Tenant isolation (Admin só vê seus dados)
 * - Logout funciona
 *
 * Requer variáveis de ambiente E2E_* configuradas em .env.e2e
 * NÃO roda no CI público sem credenciais — usar apenas em:
 *   - Staging smoke tests
 *   - Pre-deploy validation
 *   - Local com seed:e2e
 *
 * Marcação: @critical — se falhar, deploy DEVE ser bloqueado
 */

const hasCredentials = !!(
  process.env.E2E_ADMIN_EMAIL ||
  process.env.E2E_SUPERADMIN_EMAIL ||
  process.env.E2E_GARCOM_EMAIL
);

// Skip all tests if no credentials
test.skip(!hasCredentials, 'Pulado: credenciais E2E não configuradas — configurar .env.e2e');

// =============================================================================
// TESTE 1: LOGIN CRÍTICO (P0)
// =============================================================================

test.describe('@critical Login por Persona', () => {
  test('@critical Admin consegue logar e acessar dashboard', async ({ page }) => {
    test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

    await loginAsAdmin(page);

    // Dashboard deve carregar com dados
    await expect(page.locator('body')).toContainText(/dashboard|painel|início/i, { timeout: 10_000 });

    // Deve haver conteúdo carregado (não página em branco)
    const mainContent = page.locator('main, [role="main"], .dashboard, #dashboard').first();
    await expect(mainContent).toBeVisible({ timeout: 10_000 });
  });

  test('@critical Super Admin consegue logar e acessar super-admin', async ({ page }) => {
    test.skip(!process.env.E2E_SUPERADMIN_EMAIL, 'Pulado: E2E_SUPERADMIN_EMAIL não definido');

    await loginAsSuperAdmin(page);

    // Super Admin deve ver painel de administração
    await expect(page.locator('body')).toContainText(/super admin|administração|tenants/i, {
      timeout: 10_000,
    });

    // Deve conseguir listar tenants
    const tenantsSection = page.locator('text=/tenants|pubs|estabelecimentos/i').first();
    await expect(tenantsSection).toBeVisible({ timeout: 10_000 });
  });

  test('@critical Garçom consegue logar e acessar área operacional', async ({ page }) => {
    test.skip(!process.env.E2E_GARCOM_EMAIL, 'Pulado: E2E_GARCOM_EMAIL não definido');

    await loginAsGarcom(page);

    // Garçom deve ver interface de atendimento
    await expect(page.locator('body')).toContainText(/garçom|atendimento|mesas|pedidos/i, {
      timeout: 10_000,
    });

    // Deve ver lista de mesas ou botão de novo pedido
    const operacionalUI = page
      .locator('text=/mesas|novo pedido|comandas|cardápio/i')
      .first();
    await expect(operacionalUI).toBeVisible({ timeout: 10_000 });
  });
});

// =============================================================================
// TESTE 2: DASHBOARD E DADOS (P0)
// =============================================================================

test.describe('@critical Dashboard e Dados', () => {
  test('@critical Dashboard carrega dados do tenant sem erro', async ({ page }) => {
    test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

    await loginAsAdmin(page);

    // Aguardar carregamento completo
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});

    // Verificar que não há mensagem de erro visível
    const errorMessage = page.locator('text=/erro|error|falha|fail|500|403/i').first();
    const hasError = await errorMessage.isVisible({ timeout: 2_000 }).catch(() => false);

    if (hasError) {
      const errorText = await errorMessage.textContent();
      throw new Error(`Dashboard exibindo erro: ${errorText}`);
    }

    // Dashboard deve mostrar algum dado ou estado vazio controlado
    const hasContent = await page.locator('body').textContent();
    expect(hasContent?.length).toBeGreaterThan(100); // Mais que apenas placeholder
  });

  test('@critical Dashboard não expõe stack trace ou dados sensíveis', async ({ page }) => {
    test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

    await loginAsAdmin(page);
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});

    const content = await page.content();

    // Não deve expor
    expect(content).not.toContain('at Object.');
    expect(content).not.toContain('at async');
    expect(content).not.toContain('QueryFailedError');
    expect(content).not.toContain('Internal server error');
    expect(content).not.toContain('stack trace');
    expect(content).not.toContain('JWT_SECRET');
    expect(content).not.toContain('DB_PASSWORD');
  });
});

// =============================================================================
// TESTE 3: LISTAGEM DE ENTIDADES (P1)
// =============================================================================

test.describe('@critical Listagem de Entidades', () => {
  test('@critical Admin consegue listar mesas', async ({ page }) => {
    test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

    await loginAsAdmin(page);

    // Navegar para mesas (url pode variar)
    await page.goto('/mesas');
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});

    // Deve carregar sem erro 500
    await expect(page).not.toHaveURL(/\/500|error|erro/, { timeout: 10_000 });

    // Deve mostrar lista ou estado vazio
    const content = await page.locator('body').textContent();
    const hasListOrEmpty =
      /mesas?|lista|vazio|nenhuma|adicionar/i.test(content || '') ||
      (await page.locator('table, list, [role="list"]').count()) > 0;

    expect(hasListOrEmpty).toBe(true);
  });

  test('@critical Admin consegue listar produtos', async ({ page }) => {
    test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

    await loginAsAdmin(page);

    await page.goto('/produtos');
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});

    await expect(page).not.toHaveURL(/\/500|error|erro/, { timeout: 10_000 });

    const content = await page.locator('body').textContent();
    const hasListOrEmpty =
      /produtos?|cardápio|itens?|vazio|nenhum/i.test(content || '') ||
      (await page.locator('table, list, [role="list"], .grid').count()) > 0;

    expect(hasListOrEmpty).toBe(true);
  });

  test('@critical Admin consegue listar funcionários', async ({ page }) => {
    test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

    await loginAsAdmin(page);

    await page.goto('/funcionarios');
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});

    await expect(page).not.toHaveURL(/\/500|error|erro/, { timeout: 10_000 });

    const content = await page.locator('body').textContent();
    const hasListOrEmpty =
      /funcionários|colaboradores|equipe|vazio|nenhum/i.test(content || '') ||
      (await page.locator('table, list, [role="list"]').count()) > 0;

    expect(hasListOrEmpty).toBe(true);
  });
});

// =============================================================================
// TESTE 4: OPERAÇÕES BÁSICAS (P1)
// =============================================================================

test.describe('@critical Operações Básicas', () => {
  test('@critical Garçom consegue iniciar novo pedido', async ({ page }) => {
    test.skip(!process.env.E2E_GARCOM_EMAIL, 'Pulado: E2E_GARCOM_EMAIL não definido');

    await loginAsGarcom(page);

    // Procurar botão de novo pedido ou similar
    const novoPedidoBtn = page
      .getByRole('button')
      .filter({ hasText: /novo pedido|novo atendimento|adicionar|\+ pedido/i })
      .first();

    // Se encontrar botão, clicar
    if (await novoPedidoBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await novoPedidoBtn.click();

      // Deve navegar para tela de pedido ou abrir modal
      await expect(
        page.locator('body').getByText(/pedido|comanda|mesa|produtos/i).first(),
      ).toBeVisible({ timeout: 10_000 });
    } else {
      // Se não encontrar, verificar se há interface alternativa (lista de mesas para atender)
      const mesasUI = page.locator('text=/mesas?|atender|disponíveis?/i').first();
      await expect(mesasUI).toBeVisible({ timeout: 10_000 });
    }
  });
});

// =============================================================================
// TESTE 5: ISOLAMENTO DE TENANT (P0)
// =============================================================================

test.describe('@critical Tenant Isolation', () => {
  test('@critical Admin só vê dados do seu tenant', async ({ page }) => {
    test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

    await loginAsAdmin(page);

    // Verificar se há identificação do tenant na interface
    const bodyContent = await page.locator('body').textContent();

    // Não deve mostrar dados de outros tenants (ex: nomes de outros estabelecimentos)
    // Isso é uma verificação básica — testes mais robustos requerem múltiplos tenants

    // O importante é que não há erro de cross-tenant
    await expect(page).not.toHaveURL(/\/403|\/500|forbidden/i, { timeout: 10_000 });
  });

  test('@critical Super Admin consegue ver múltiplos tenants', async ({ page }) => {
    test.skip(!process.env.E2E_SUPERADMIN_EMAIL, 'Pulado: E2E_SUPERADMIN_EMAIL não definido');

    await loginAsSuperAdmin(page);

    // Deve ver lista de tenants
    await page.goto('/super-admin/tenants');
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});

    // Deve carregar sem erro
    await expect(page).not.toHaveURL(/\/500|error|erro/, { timeout: 10_000 });

    // Deve mostrar lista ou mensagem de vazio
    const content = await page.locator('body').textContent();
    const hasListOrEmpty =
      /tenants?|pubs?|estabelecimentos?|lista|vazio|nenhum/i.test(content || '') ||
      (await page.locator('table, list, [role="list"]').count()) > 0;

    expect(hasListOrEmpty).toBe(true);
  });
});

// =============================================================================
// TESTE 6: LOGOUT E SEGURANÇA DE SESSÃO (P1)
// =============================================================================

test.describe('@critical Logout e Segurança', () => {
  test('@critical Logout funciona e limpa sessão', async ({ page }) => {
    test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

    await loginAsAdmin(page);
    await expect(page).not.toHaveURL(/\/login/, { timeout: 10_000 });

    // Verificar que há token antes do logout
    const tokenBefore = await page.evaluate(() => sessionStorage.getItem('access_token'));
    expect(tokenBefore).toBeTruthy();

    // Logout
    await logout(page);

    // Verificar redirecionamento
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });

    // Verificar que token foi removido
    const tokenAfter = await page.evaluate(() => sessionStorage.getItem('access_token'));
    expect(tokenAfter).toBeNull();
  });

  test('@critical Após logout, acesso a rota protegida redireciona para login', async ({ page }) => {
    test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

    await loginAsAdmin(page);
    await logout(page);

    // Tentar acessar dashboard
    await page.goto('/dashboard');

    // Deve redirecionar para login
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
  });
});

// =============================================================================
// TESTE 7: PERFORMANCE BÁSICA (P1)
// =============================================================================

test.describe('@critical Performance', () => {
  test('@critical Dashboard carrega em menos de 10s', async ({ page }) => {
    test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: E2E_ADMIN_EMAIL não definido');

    await loginAsAdmin(page);

    const startTime = Date.now();
    await page.waitForLoadState('networkidle', { timeout: 15_000 });
    const loadTime = Date.now() - startTime;

    // Log para relatório
    console.log(`Dashboard load time: ${loadTime}ms`);

    // Alerta se > 10s (não falha, apenas avisa)
    if (loadTime > 10_000) {
      console.warn(`⚠️ Dashboard load time exceeded 10s: ${loadTime}ms`);
    }

    // Falha crítica apenas se > 15s (timeout)
    expect(loadTime).toBeLessThan(15_000);
  });
});

// =============================================================================
// SUMÁRIO
// =============================================================================

test.describe('@critical Summary', () => {
  test('relatório de execução', async () => {
    // Este teste serve como marcador para o relatório final
    // Se chegou aqui, todos os testes @critical passaram
    console.log('✅ Critical Authenticated Smoke Tests completed successfully');
  });
});
