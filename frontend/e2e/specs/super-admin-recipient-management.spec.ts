import { expect, test } from '@playwright/test';

type RecipientRole = 'PRIMARY_OWNER' | 'BILLING_CONTACT' | 'SECURITY_CONTACT';

type Assignment = {
  assignmentId: string;
  funcionarioId: string;
  role: RecipientRole;
  assignedAt: string;
  isActive: true;
  recipientState: 'RESOLVED';
  display: {
    name: string;
    emailMasked: string;
    cargo: 'ADMIN' | 'GERENTE';
    status: 'ATIVO';
  };
};

const tenant = {
  id: 'tenant-ui-test',
  nome: 'Tenant UI Teste',
  slug: 'tenant-ui-teste',
  status: 'ATIVO',
  plano: 'PRO',
  lifecycleType: 'NORMAL',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  pedidosHoje: 0,
  pedidos24h: 0,
  comandasAbertas: 0,
  totalFuncionarios: 3,
  funcionariosAtivos: 3,
  mesasTotal: 0,
  pagamentoEmDia: true,
  gatewaysAtivos: [],
  stats: {
    totalPedidos: 0,
    pedidosHoje: 0,
    totalComandas: 0,
    comandasAbertas: 0,
    totalFuncionarios: 3,
    funcionariosAtivos: 3,
  },
};

const candidates = [
  { funcionarioId: 'owner-1', name: 'Owner Um', emailMasked: 'o***@example.com', cargo: 'ADMIN', status: 'ATIVO' },
  { funcionarioId: 'owner-2', name: 'Owner Dois', emailMasked: 'd***@example.com', cargo: 'GERENTE', status: 'ATIVO' },
  { funcionarioId: 'billing-1', name: 'Financeiro', emailMasked: 'f***@example.com', cargo: 'GERENTE', status: 'ATIVO' },
  { funcionarioId: 'security-1', name: 'Seguranca', emailMasked: 's***@example.com', cargo: 'ADMIN', status: 'ATIVO' },
] as const;

function fakeJwt() {
  const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: 'super-admin-ui-test', nome: 'Super Admin', cargo: 'SUPER_ADMIN', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
}

function assignment(funcionarioId: string, role: RecipientRole): Assignment {
  const candidate = candidates.find((item) => item.funcionarioId === funcionarioId)!;
  return {
    assignmentId: `${role.toLowerCase()}-${funcionarioId}`,
    funcionarioId,
    role,
    assignedAt: '2026-01-01T00:00:00.000Z',
    isActive: true,
    recipientState: 'RESOLVED',
    display: {
      name: candidate.name,
      emailMasked: candidate.emailMasked,
      cargo: candidate.cargo,
      status: 'ATIVO',
    },
  };
}

test.describe('Super Admin recipient management UI', () => {
  test.beforeEach(async ({ context, page }) => {
    const token = fakeJwt();
    await context.addCookies([{ name: 'access_token', value: token, domain: 'localhost', path: '/' }]);
    await page.addInitScript((accessToken) => sessionStorage.setItem('access_token', accessToken), token);
  });

  test('gerencia owner, billing e security com mocks locais', async ({ page }) => {
    let primaryOwners: Assignment[] = [];
    let billingContacts: Assignment[] = [];
    let securityContacts: Assignment[] = [];
    let managementReads = 0;
    const mutationUrls: string[] = [];

    await page.route('**/api/proxy/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.replace('/api/proxy', '');

      if (request.method() === 'GET' && path === '/plan/features') {
        return route.fulfill({
          json: {
            plano: 'PRO',
            features: { pedidos: true, comandas: true, mesas: true, produtos: true, funcionarios: true },
            limits: { maxMesas: 50, maxFuncionarios: 20, maxProdutos: 500, maxAmbientes: 3, maxEventos: 0, storageGB: 10 },
            allFeatures: ['pedidos', 'comandas', 'mesas', 'produtos', 'funcionarios'],
          },
        });
      }
      if (request.method() === 'GET' && path === '/super-admin/tenants') {
        return route.fulfill({ json: [tenant] });
      }
      if (request.method() === 'GET' && path === `/super-admin/tenants/${tenant.id}`) {
        return route.fulfill({ json: tenant });
      }
      if (request.method() === 'GET' && path === `/super-admin/tenants/${tenant.id}/funcionarios`) {
        return route.fulfill({ json: [] });
      }
      if (request.method() === 'GET' && path === `/super-admin/tenants/${tenant.id}/empresa`) {
        return route.fulfill({ json: null });
      }
      if (request.method() === 'GET' && path === '/super-admin/entitlements/lifecycle-notifications/recipients/management-state') {
        managementReads += 1;
        return route.fulfill({
          json: {
            tenantId: tenant.id,
            readiness: {
              primaryOwner: { readiness: primaryOwners.length ? 'CONFIGURED_VALID' : 'NOT_CONFIGURED', blockers: [], warnings: [], recipientCount: primaryOwners.length, resolved: !!primaryOwners.length, source: primaryOwners.length ? 'CONFIGURED_ROLE' : null, legacyResolutionActive: false },
              billingContact: { readiness: billingContacts.length ? 'CONFIGURED_VALID' : 'NOT_CONFIGURED', blockers: [], warnings: [], recipientCount: billingContacts.length, resolved: !!billingContacts.length, source: billingContacts.length ? 'CONFIGURED_ROLE' : null, legacyResolutionActive: false },
              securityContact: { readiness: securityContacts.length ? 'CONFIGURED_VALID' : 'NOT_CONFIGURED', blockers: [], warnings: [], recipientCount: securityContacts.length, resolved: !!securityContacts.length, source: securityContacts.length ? 'CONFIGURED_ROLE' : null, legacyResolutionActive: false },
              allActiveAdmins: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: 2, resolved: true, source: 'ALL_ACTIVE_ADMINS', legacyResolutionActive: false },
            },
            assignments: {
              primaryOwners,
              currentPrimaryOwnerAssignmentId: primaryOwners[0]?.assignmentId ?? null,
              billingContacts,
              securityContacts,
            },
            eligibleCandidates: {
              primaryOwner: candidates.filter((item) => item.funcionarioId.startsWith('owner')),
              billingContact: candidates.filter((item) => ['owner-2', 'billing-1'].includes(item.funcionarioId)),
              securityContact: candidates.filter((item) => ['owner-1', 'security-1'].includes(item.funcionarioId)),
            },
          },
        });
      }
      if (request.method() === 'POST' && path === '/super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer') {
        mutationUrls.push(path);
        const body = request.postDataJSON();
        primaryOwners = [assignment(body.newFuncionarioId, 'PRIMARY_OWNER')];
        return route.fulfill({ json: { status: 'TRANSFERRED', tenantId: tenant.id, previousOwnerAssignmentId: body.expectedCurrentOwnerAssignmentId, newOwnerAssignmentId: primaryOwners[0].assignmentId, readiness: 'CONFIGURED_VALID' } });
      }
      if (request.method() === 'POST' && path === '/super-admin/entitlements/lifecycle-notifications/recipients') {
        mutationUrls.push(path);
        const body = request.postDataJSON();
        if (body.role === 'BILLING_CONTACT') billingContacts = [assignment(body.funcionarioId, 'BILLING_CONTACT')];
        if (body.role === 'SECURITY_CONTACT') securityContacts = [assignment(body.funcionarioId, 'SECURITY_CONTACT')];
        return route.fulfill({ json: { status: 'ASSIGNED', tenantId: tenant.id, assignmentId: `${body.role.toLowerCase()}-${body.funcionarioId}`, role: body.role, funcionarioId: body.funcionarioId, readiness: 'CONFIGURED_VALID' } });
      }
      if (request.method() === 'POST' && path === '/super-admin/entitlements/lifecycle-notifications/recipients/revoke') {
        mutationUrls.push(path);
        const body = request.postDataJSON();
        billingContacts = billingContacts.filter((item) => item.assignmentId !== body.recipientAssignmentId);
        securityContacts = securityContacts.filter((item) => item.assignmentId !== body.recipientAssignmentId);
        primaryOwners = primaryOwners.filter((item) => item.assignmentId !== body.recipientAssignmentId);
        return route.fulfill({ json: { status: 'REVOKED', tenantId: tenant.id, assignmentId: body.recipientAssignmentId, role: body.expectedRole, readiness: 'NOT_CONFIGURED' } });
      }

      return route.fulfill({ status: 500, json: { message: `Unexpected request: ${request.method()} ${path}` } });
    });

    await page.goto('/super-admin/tenants');
    await page.getByTitle('Ver Detalhes').click();
    await page.getByRole('tab', { name: /Destinatários/i }).click();
    await expect(page.getByText('Primary owner: Não configurado')).toBeVisible();

    await page.getByRole('button', { name: /Definir responsável principal/i }).click();
    await expect(page.getByRole('button', { name: /^Confirmar$/i })).toBeDisabled();
    await page.getByRole('alertdialog').locator('select').selectOption('owner-1');
    await page.getByRole('button', { name: /^Confirmar$/i }).click();
    await expect(page.getByText(/Atribuição atualizada/)).toBeVisible();

    await page.getByRole('button', { name: /Adicionar contato financeiro/i }).click();
    await page.getByRole('alertdialog').locator('select').selectOption('billing-1');
    await page.getByRole('button', { name: /^Confirmar$/i }).click();
    await expect(page.getByText('Billing contacts (1)')).toBeVisible();

    await page.getByRole('button', { name: /Adicionar contato de segurança/i }).click();
    await page.getByRole('alertdialog').locator('select').selectOption('security-1');
    await page.getByRole('button', { name: /^Confirmar$/i }).click();
    await expect(page.getByText('Security contacts (1)')).toBeVisible();

    await page.getByRole('button', { name: /Transferir responsável principal/i }).click();
    await page.getByRole('alertdialog').locator('select').selectOption('owner-2');
    await page.getByRole('button', { name: /^Confirmar$/i }).click();
    await expect(page.locator('li').filter({ hasText: 'Owner Dois' }).filter({ hasText: 'd***@example.com' }).first()).toBeVisible();

    await page.locator('li').filter({ hasText: 'Financeiro' }).getByRole('button', { name: /Revogar atribuição/i }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /Revogar atribuição/i }).click();
    await expect(page.getByText('Billing contacts (0)')).toBeVisible();

    await page.getByRole('button', { name: /Adicionar contato financeiro/i }).click();
    await page.getByRole('button', { name: /Cancelar/i }).click();
    await expect(page.getByRole('alertdialog')).toBeHidden();

    expect(managementReads).toBeGreaterThanOrEqual(6);
    expect(mutationUrls).toEqual([
      '/super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer',
      '/super-admin/entitlements/lifecycle-notifications/recipients',
      '/super-admin/entitlements/lifecycle-notifications/recipients',
      '/super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer',
      '/super-admin/entitlements/lifecycle-notifications/recipients/revoke',
    ]);
  });

  test('trata conflito 409 e permanece responsivo no modal', async ({ page }) => {
    let primaryOwners: Assignment[] = [assignment('owner-1', 'PRIMARY_OWNER')];
    let reads = 0;

    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/proxy/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.replace('/api/proxy', '');

      if (request.method() === 'GET' && path === '/plan/features') {
        return route.fulfill({
          json: {
            plano: 'PRO',
            features: { pedidos: true, comandas: true, mesas: true, produtos: true, funcionarios: true },
            limits: { maxMesas: 50, maxFuncionarios: 20, maxProdutos: 500, maxAmbientes: 3, maxEventos: 0, storageGB: 10 },
            allFeatures: ['pedidos', 'comandas', 'mesas', 'produtos', 'funcionarios'],
          },
        });
      }
      if (request.method() === 'GET' && path === '/super-admin/tenants') return route.fulfill({ json: [tenant] });
      if (request.method() === 'GET' && path === `/super-admin/tenants/${tenant.id}`) return route.fulfill({ json: tenant });
      if (request.method() === 'GET' && path === `/super-admin/tenants/${tenant.id}/funcionarios`) return route.fulfill({ json: [] });
      if (request.method() === 'GET' && path === `/super-admin/tenants/${tenant.id}/empresa`) return route.fulfill({ json: null });
      if (request.method() === 'GET' && path === '/super-admin/entitlements/lifecycle-notifications/recipients/management-state') {
        reads += 1;
        return route.fulfill({
          json: {
            tenantId: tenant.id,
            readiness: {
              primaryOwner: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: primaryOwners.length, resolved: true, source: 'CONFIGURED_ROLE', legacyResolutionActive: false },
              billingContact: { readiness: 'NOT_CONFIGURED', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: false },
              securityContact: { readiness: 'NOT_CONFIGURED', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: false },
              allActiveAdmins: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: 2, resolved: true, source: 'ALL_ACTIVE_ADMINS', legacyResolutionActive: false },
            },
            assignments: { primaryOwners, currentPrimaryOwnerAssignmentId: primaryOwners[0]?.assignmentId ?? null, billingContacts: [], securityContacts: [] },
            eligibleCandidates: {
              primaryOwner: candidates.filter((item) => item.funcionarioId.startsWith('owner')),
              billingContact: [],
              securityContact: [],
            },
          },
        });
      }
      if (request.method() === 'POST' && path === '/super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer') {
        primaryOwners = [assignment('owner-2', 'PRIMARY_OWNER')];
        return route.fulfill({ status: 409, json: { code: 'PRIMARY_OWNER_EXPECTATION_MISMATCH' } });
      }
      return route.fulfill({ status: 500, json: { message: `Unexpected request: ${request.method()} ${path}` } });
    });

    await page.goto('/super-admin/tenants');
    await page.getByTitle('Ver Detalhes').click();
    await page.getByRole('tab', { name: /Destinatários/i }).click();
    await page.getByRole('button', { name: /Transferir responsável principal/i }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toBeHidden();

    await page.getByRole('button', { name: /Transferir responsável principal/i }).click();
    await page.getByRole('alertdialog').locator('select').selectOption('owner-2');
    await page.getByRole('button', { name: /^Confirmar$/i }).click();
    await expect(page.getByText('Outro operador alterou o responsável principal. O estado foi atualizado.')).toBeVisible();
    await expect(page.locator('li').filter({ hasText: 'Owner Dois' }).filter({ hasText: 'd***@example.com' }).first()).toBeVisible();
    expect(reads).toBeGreaterThanOrEqual(2);

    const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(hasHorizontalOverflow).toBeFalsy();
  });
});
