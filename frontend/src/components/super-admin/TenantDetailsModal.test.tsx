import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import TenantDetailsModal from './TenantDetailsModal';
import superAdminService from '@/services/superAdminService';

jest.mock('@/services/superAdminService', () => ({
  __esModule: true,
  default: {
    getTenantDetails: jest.fn(),
    listTenantFuncionarios: jest.fn(),
    getEmpresaByTenant: jest.fn(),
    getLifecycleNotificationRecipientManagementState: jest.fn(),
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

const ACTIVE_AUTHORIZATION_REASON = 'Já existe autorização ativa para este tenant.';

const makeActiveAuthorization = (overrides = {}) => ({
  id: 'auth-1',
  tenantId: 'tenant-1',
  expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
  createdAt: new Date().toISOString(),
  requestedByEmail: 'super@example.com',
  reason: 'Janela operacional aprovada',
  usedAt: null,
  revokedAt: null,
  ...overrides,
});

const baseEligibility = {
  canRequestAuthorization: true,
  canExecuteHardDelete: false,
  reasons: [],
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
  fireEvent.click(screen.getAllByRole('tab', { name: /^ações$/i })[0]);
};

const clickRecipientsTab = () => {
  fireEvent.click(screen.getAllByRole('tab', { name: /^destinatários$/i })[0]);
};

describe('TenantDetailsModal hard delete authorization UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (superAdminService.getTenantDetails as jest.Mock).mockResolvedValue(tenant);
    (superAdminService.listTenantFuncionarios as jest.Mock).mockResolvedValue([]);
    (superAdminService.getEmpresaByTenant as jest.Mock).mockResolvedValue(null);
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValue({
      tenantId: 'tenant-1',
      readiness: {
        primaryOwner: { readiness: 'CONFIGURED_INVALID', blockers: ['MULTIPLE_PRIMARY_OWNERS'], warnings: [], recipientCount: 2, resolved: false, source: null, legacyResolutionActive: false },
        billingContact: { readiness: 'NOT_CONFIGURED', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: false },
        securityContact: { readiness: 'LEGACY_ONLY', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: true },
        allActiveAdmins: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: 1, resolved: true, source: 'ALL_ACTIVE_ADMINS', legacyResolutionActive: false },
      },
      assignments: {
        primaryOwners: [
          { assignmentId: 'owner-a', funcionarioId: 'f-a', role: 'PRIMARY_OWNER', assignedAt: '2026-01-01', isActive: true, recipientState: 'RESOLVED', display: { name: 'Ana', emailMasked: 'a***@example.com', cargo: 'ADMIN', status: 'ATIVO' } },
          { assignmentId: 'owner-b', funcionarioId: 'f-b', role: 'PRIMARY_OWNER', assignedAt: '2026-01-01', isActive: true, recipientState: 'RESOLVED', display: { name: 'Bia', emailMasked: 'b***@example.com', cargo: 'ADMIN', status: 'ATIVO' } },
        ], currentPrimaryOwnerAssignmentId: null, billingContacts: [],
        securityContacts: [{ assignmentId: 'orphan', funcionarioId: 'missing', role: 'SECURITY_CONTACT', assignedAt: '2026-01-01', isActive: true, recipientState: 'MISSING_FUNCIONARIO', display: { name: null, cargo: null, status: null } }],
      },
      eligibleCandidates: { primaryOwner: [], billingContact: [], securityContact: [] },
    });
  });

  it('mantém inconsistências e órfãos visíveis sem oferecer ações mutáveis', async () => {
    render(<TenantDetailsModal tenantId="tenant-1" onClose={jest.fn()} onUpdate={jest.fn()} />);
    await screen.findByText('Tenant Teste');
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).not.toHaveBeenCalled();
    clickRecipientsTab();

    expect(await screen.findByText(/Inconsistência: há múltiplos owners ativos/i)).toBeInTheDocument();
    expect(screen.getByText(/Primary owner: Configuração inválida/i)).toBeInTheDocument();
    expect(screen.getByText(/Billing: Não configurado/i)).toBeInTheDocument();
    expect(screen.getByText(/Security: Somente legado/i)).toBeInTheDocument();
    expect(screen.getByText(/MULTIPLE_PRIMARY_OWNERS/i)).toBeInTheDocument();
    expect(screen.getByText(/assignment órfão preservado/i)).toBeInTheDocument();
    expect(screen.getAllByText('Nenhum candidato elegível.')).toHaveLength(3);
    expect(screen.getByText(/Ações de gestão serão disponibilizadas/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /atribuir|transferir|revogar|salvar/i })).not.toBeInTheDocument();
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledWith('tenant-1');
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('tab', { name: /informações/i }));
    clickRecipientsTab();

    expect(await screen.findByText(/Inconsistência: há múltiplos owners ativos/i)).toBeInTheDocument();
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledTimes(1);
  });

  it('renderiza blockers do backend e mantém o hard delete final desabilitado', async () => {
    (superAdminService.getHardDeleteEligibility as jest.Mock).mockResolvedValue({
      ...baseEligibility,
      canRequestAuthorization: false,
      reasons: ['Tenant possui assinatura ativa.'],
    });

    render(<TenantDetailsModal tenantId="tenant-1" onClose={jest.fn()} onUpdate={jest.fn()} />);

    await screen.findByText('Tenant Teste');
    clickActionsTab();

    expect(await screen.findByText('Condições retornadas pelo backend')).toBeInTheDocument();
    expect(screen.getByText('Tenant possui assinatura ativa.')).toBeInTheDocument();
    expect(screen.queryByText('Estado da autorização')).not.toBeInTheDocument();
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
      activeAuthorization: makeActiveAuthorization(),
    });

    render(<TenantDetailsModal tenantId="tenant-1" onClose={jest.fn()} onUpdate={jest.fn()} />);

    await screen.findByText('Tenant Teste');
    clickActionsTab();

    await waitFor(() => expect(superAdminService.getHardDeleteEligibility).toHaveBeenCalledWith('tenant-1'));
    expect(await screen.findByText('Estado da autorização')).toBeInTheDocument();
    expect(await screen.findByText(/Hard delete autorizado temporariamente/i)).toBeInTheDocument();
    expect(screen.getByText(/Expira em/i)).toBeInTheDocument();
    expect(screen.getByText(/autorizado por super@example.com/i)).toBeInTheDocument();
    expect(screen.getByText(/Motivo: Janela operacional aprovada/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Deletar Permanentemente/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Autorizar hard delete por 15 minutos/i })).toBeDisabled();
  });

  it('mostra autorização ativa como estado e não duplica a razão informativa em condições', async () => {
    (superAdminService.getHardDeleteEligibility as jest.Mock).mockResolvedValue({
      ...baseEligibility,
      canRequestAuthorization: false,
      canExecuteHardDelete: true,
      reasons: [ACTIVE_AUTHORIZATION_REASON],
      activeAuthorization: makeActiveAuthorization(),
    });

    render(<TenantDetailsModal tenantId="tenant-1" onClose={jest.fn()} onUpdate={jest.fn()} />);

    await screen.findByText('Tenant Teste');
    clickActionsTab();

    expect(await screen.findByText('Estado da autorização')).toBeInTheDocument();
    expect(screen.getByText(/Hard delete autorizado temporariamente/i)).toBeInTheDocument();
    expect(screen.getByText(/Expira em/i)).toBeInTheDocument();
    expect(screen.queryByText('Condições retornadas pelo backend')).not.toBeInTheDocument();
    expect(screen.queryByText(ACTIVE_AUTHORIZATION_REASON)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Deletar Permanentemente/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Autorizar hard delete por 15 minutos/i })).toBeDisabled();
  });

  it('mantém bloqueios reais visíveis sem estado de autorização ativa', async () => {
    (superAdminService.getHardDeleteEligibility as jest.Mock).mockResolvedValue({
      ...baseEligibility,
      canRequestAuthorization: false,
      canExecuteHardDelete: false,
      reasons: ['Tenant possui assinatura ativa.'],
      activeAuthorization: null,
    });

    render(<TenantDetailsModal tenantId="tenant-1" onClose={jest.fn()} onUpdate={jest.fn()} />);

    await screen.findByText('Tenant Teste');
    clickActionsTab();

    expect(await screen.findByText('Condições retornadas pelo backend')).toBeInTheDocument();
    expect(screen.getByText('Tenant possui assinatura ativa.')).toBeInTheDocument();
    expect(screen.queryByText('Estado da autorização')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Deletar Permanentemente/i })).toBeDisabled();
  });

  it('filtra só a razão informativa quando há razões mistas', async () => {
    (superAdminService.getHardDeleteEligibility as jest.Mock).mockResolvedValue({
      ...baseEligibility,
      canRequestAuthorization: false,
      canExecuteHardDelete: false,
      reasons: [
        ACTIVE_AUTHORIZATION_REASON,
        'Storage report contém blockedUnsafeObjects.',
      ],
      activeAuthorization: makeActiveAuthorization(),
    });

    render(<TenantDetailsModal tenantId="tenant-1" onClose={jest.fn()} onUpdate={jest.fn()} />);

    await screen.findByText('Tenant Teste');
    clickActionsTab();

    expect(await screen.findByText('Estado da autorização')).toBeInTheDocument();
    expect(screen.getByText('Condições retornadas pelo backend')).toBeInTheDocument();
    expect(screen.queryByText(ACTIVE_AUTHORIZATION_REASON)).not.toBeInTheDocument();
    expect(screen.getByText('Storage report contém blockedUnsafeObjects.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Deletar Permanentemente/i })).toBeDisabled();
  });
});
