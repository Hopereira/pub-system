import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import TenantDetailsModal from './TenantDetailsModal';
import superAdminService from '@/services/superAdminService';

jest.mock('@/services/superAdminService', () => ({
  __esModule: true,
  default: {
    getTenantDetails: jest.fn(),
    listTenantFuncionarios: jest.fn(),
    getEmpresaByTenant: jest.fn(),
    getHardDeleteEligibility: jest.fn(),
    authorizeHardDelete: jest.fn(),
    revokeHardDeleteAuthorization: jest.fn(),
    hardDeleteTenant: jest.fn(),
  },
}));

jest.mock('@/services/tenantTimelineService', () => ({
  __esModule: true,
  default: {
    listTenantTimeline: jest.fn(),
    addManualNote: jest.fn(),
  },
  SEVERITY_COLORS: {},
  SEVERITY_LABELS: {
    info: 'Info',
    success: 'Sucesso',
    warning: 'Aviso',
    error: 'Erro',
    critical: 'Crítico',
  },
  EVENT_TYPE_LABELS: {},
}));

jest.mock('@/services/superAdminAuditService', () => ({
  __esModule: true,
  default: {
    listTenantAuditLogs: jest.fn(),
  },
  AUDIT_ACTION_LABELS: {},
  AUDIT_SEVERITY_CONFIG: {},
}));

const tenant = {
  id: 'tenant-1',
  nome: 'Tenant Teste',
  slug: 'tenant-teste',
  cnpj: null,
  status: 'SUSPENSO',
  plano: 'PRO',
  lifecycleType: 'NORMAL',
  trialEndsAt: null,
  scheduledDeletionAt: '2026-01-01T00:00:00.000Z',
  config: {},
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  admin: null,
  stats: {
    totalPedidos: 0,
    pedidosHoje: 0,
    totalComandas: 0,
    comandasAbertas: 0,
    totalFuncionarios: 0,
    funcionariosAtivos: 0,
  },
};

const baseEligibility = {
  canRequestAuthorization: false,
  canExecuteHardDelete: false,
  reasons: ['HARD_DELETE_AUTHORIZATION_REQUIRED'],
  deletionReport: {
    tenantId: 'tenant-1',
    tenantSlug: 'tenant-teste',
    tenantNome: 'Tenant Teste',
    scheduledDeletionAt: '2026-01-01T00:00:00.000Z',
    suspendedAt: null,
    dryRun: true,
    blocked: false,
    items: [{ table: 'pedidos', count: 2 }],
    totalRows: 2,
    generatedAt: '2026-01-02T00:00:00.000Z',
  },
  storageReport: {
    prefix: 'tenants/tenant-1/',
    objectCount: 1,
    totalBytes: 1024,
    examples: ['tenants/tenant-1/logo.png'],
    blockedUnsafeObjects: [],
  },
  backupStatus: {
    status: 'unknown',
    message: 'Backup não integrado neste fluxo',
  },
  activeAuthorization: null,
};

const clickActionsTab = () => {
  const actionsButton = screen
    .getAllByRole('button')
    .find(button => button.textContent?.trim() === 'Ações');
  expect(actionsButton).toBeDefined();
  fireEvent.click(actionsButton as HTMLButtonElement);
};

describe('TenantDetailsModal hard delete authorization UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (superAdminService.getTenantDetails as jest.Mock).mockResolvedValue(tenant);
    (superAdminService.listTenantFuncionarios as jest.Mock).mockResolvedValue([]);
    (superAdminService.getEmpresaByTenant as jest.Mock).mockResolvedValue(null);
  });

  it('renderiza blockers do backend e mantém o hard delete final desabilitado', async () => {
    (superAdminService.getHardDeleteEligibility as jest.Mock).mockResolvedValue(baseEligibility);

    render(<TenantDetailsModal tenantId="tenant-1" onClose={jest.fn()} onUpdate={jest.fn()} />);

    await screen.findByText('Tenant Teste');
    clickActionsTab();

    expect(await screen.findByText('HARD_DELETE_AUTHORIZATION_REQUIRED')).toBeInTheDocument();
    expect(screen.getByText('tenants/tenant-1/')).toBeInTheDocument();
    expect(screen.getByText('Backup não integrado neste fluxo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Deletar Permanentemente/i })).toBeDisabled();
  });

  it('habilita o hard delete final somente quando canExecuteHardDelete vem do backend', async () => {
    process.env.NEXT_PUBLIC_HARD_DELETE_ENABLED = 'false';
    (superAdminService.getHardDeleteEligibility as jest.Mock).mockResolvedValue({
      ...baseEligibility,
      canExecuteHardDelete: true,
      reasons: [],
      activeAuthorization: {
        id: 'auth-1',
        tenantId: 'tenant-1',
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        createdAt: new Date().toISOString(),
        requestedByEmail: 'super@example.com',
        reason: 'Janela operacional aprovada',
        usedAt: null,
        revokedAt: null,
      },
    });

    render(<TenantDetailsModal tenantId="tenant-1" onClose={jest.fn()} onUpdate={jest.fn()} />);

    await screen.findByText('Tenant Teste');
    clickActionsTab();

    await waitFor(() => expect(superAdminService.getHardDeleteEligibility).toHaveBeenCalledWith('tenant-1'));
    expect(await screen.findByText(/Hard delete autorizado temporariamente/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Deletar Permanentemente/i })).toBeEnabled();
  });
});
