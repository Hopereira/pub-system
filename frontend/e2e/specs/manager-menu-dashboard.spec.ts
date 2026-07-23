import { BrowserContext, expect, Page, test } from '@playwright/test';

type Cargo = 'ADMIN' | 'GERENTE';

const fullFeatures = {
  pedidos: true,
  comandas: true,
  mesas: true,
  produtos: true,
  funcionarios: true,
  cardapio_digital: true,
  eventos: true,
  analytics: true,
  caixa_avancado: true,
  backup_export: true,
  slug_url: true,
};

function fakeJwt(cargo: Cargo) {
  const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
    sub: `${cargo.toLowerCase()}-menu-test`,
    id: `${cargo.toLowerCase()}-menu-test`,
    nome: `${cargo} Menu Test`,
    cargo,
    empresaId: 'tenant-menu-test',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.sig`;
}

async function authenticate(context: BrowserContext, page: Page, cargo: Cargo) {
  const token = fakeJwt(cargo);
  await context.addCookies([{ name: 'access_token', value: token, domain: 'localhost', path: '/' }]);
  await page.addInitScript((accessToken) => sessionStorage.setItem('access_token', accessToken), token);
}

async function mockTenantApis(page: Page, features: Record<string, boolean>) {
  await page.route('**/api/proxy/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/proxy', '');

    if (request.method() === 'GET' && path === '/plan/features') {
      return route.fulfill({
        json: {
          plano: 'PRO',
          features,
          limits: { maxMesas: 50, maxFuncionarios: 20, maxProdutos: 500, maxAmbientes: 3, maxEventos: 10, storageGB: 10 },
          allFeatures: Object.keys(features),
        },
      });
    }

    if (request.method() === 'GET' && path === '/support/notifications/unread-count') {
      return route.fulfill({ json: { count: 0 } });
    }

    if (request.method() === 'GET' && path === '/ambientes') {
      return route.fulfill({ json: [{ id: 'ambiente-1', nome: 'Salao', tipo: 'salao', ativo: true }] });
    }

    if (request.method() === 'GET' && path.startsWith('/caixa/analytics/resumo')) {
      return route.fulfill({
        json: {
          financeiro: { totalVendas: 0, quantidadeVendas: 0, ticketMedio: 0 },
          produtosMaisVendidos: [],
          porFormaPagamento: [],
        },
      });
    }

    if (request.method() === 'GET' && path === '/comandas/search') return route.fulfill({ json: [] });
    if (request.method() === 'GET' && path === '/mesas') return route.fulfill({ json: [] });
    if (request.method() === 'GET' && path === '/pedidos') return route.fulfill({ json: [] });
    if (request.method() === 'GET' && path === '/avaliacoes/estatisticas/hoje') {
      return route.fulfill({ json: { taxaSatisfacao: 0, mediaSatisfacao: 0, totalAvaliacoes: 0 } });
    }
    if (request.method() === 'GET' && path.startsWith('/analytics/pedidos/relatorio-geral')) {
      return route.fulfill({ status: 403, json: { message: 'Forbidden' } });
    }

    return route.fulfill({ status: 200, json: [] });
  });
}

test.describe('Menu e dashboard do GERENTE', () => {
  test.describe.configure({ timeout: 120_000 });

  test('GERENTE ve rotinas operacionais permitidas e nao ve atalhos estruturais', async ({ context, page }) => {
    await authenticate(context, page, 'GERENTE');
    await mockTenantApis(page, fullFeatures);

    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('link', { name: /Gerir Cardápio/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Ambientes/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Agenda de Eventos/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Páginas de Boas-Vindas/i })).toBeVisible();

    await expect(page.getByRole('link', { name: /^Empresa$/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Slug e URL Pública/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Exportação de dados/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Meu Plano/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^Relatórios$/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Ver relatórios completos/i })).toHaveCount(0);

    await page.goto('/dashboard/admin/ambientes', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Salao')).toBeVisible();
    await expect(page.getByRole('button', { name: /Adicionar Novo Ambiente/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Configurar Layout/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Editar$/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Apagar$/i })).toHaveCount(0);

    await page.goto('/dashboard/relatorios', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/Acesso Negado|acesso negado/i)).toBeVisible();
  });

  test('GERENTE com plano limitado nao recebe links clicaveis de features bloqueadas', async ({ context, page }) => {
    await authenticate(context, page, 'GERENTE');
    await mockTenantApis(page, { ...fullFeatures, produtos: false, eventos: false, cardapio_digital: false });

    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('link', { name: /Gerir Cardápio/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Ambientes/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Agenda de Eventos/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Páginas de Boas-Vindas/i })).toHaveCount(0);

    const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(hasHorizontalOverflow).toBeFalsy();
  });
});
