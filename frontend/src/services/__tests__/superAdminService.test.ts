import api from '../api';
import superAdminService from '../superAdminService';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('superAdminService hard delete authorization', () => {
  beforeEach(() => jest.clearAllMocks());

  it('consulta eligibility no endpoint de autorização de hard delete', async () => {
    const response = {
      canRequestAuthorization: true,
      canExecuteHardDelete: false,
      reasons: ['HARD_DELETE_AUTHORIZATION_REQUIRED'],
      deletionReport: null,
      storageReport: null,
      backupStatus: { status: 'unknown', message: 'Backup não integrado neste fluxo' },
      activeAuthorization: null,
    };
    (api.get as jest.Mock).mockResolvedValue({ data: response });

    await expect(superAdminService.getHardDeleteEligibility('tenant-1')).resolves.toEqual(response);

    expect(api.get).toHaveBeenCalledWith('/super-admin/tenants/tenant-1/hard-delete/eligibility');
  });

  const managementState = {
    tenantId: 'tenant-1',
    readiness: {
      primaryOwner: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: 1, resolved: true, source: 'CONFIGURED_ROLE', legacyResolutionActive: false },
      billingContact: { readiness: 'NOT_CONFIGURED', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: false },
      securityContact: { readiness: 'LEGACY_ONLY', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: true },
      allActiveAdmins: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: 1, resolved: true, source: 'ALL_ACTIVE_ADMINS', legacyResolutionActive: false },
    },
    assignments: {
      primaryOwners: [{ assignmentId: 'owner-1', funcionarioId: 'employee-1', role: 'PRIMARY_OWNER', assignedAt: '2026-01-01T00:00:00.000Z', isActive: true, recipientState: 'RESOLVED', display: { name: 'Owner', emailMasked: 'o***@example.com', cargo: 'ADMIN', status: 'ATIVO' } }],
      currentPrimaryOwnerAssignmentId: 'owner-1',
      billingContacts: [],
      securityContacts: [{ assignmentId: 'orphan-1', funcionarioId: 'missing-1', role: 'SECURITY_CONTACT', assignedAt: '2026-01-01T00:00:00.000Z', isActive: true, recipientState: 'MISSING_FUNCIONARIO', display: { name: null, cargo: null, status: null } }],
    },
    eligibleCandidates: {
      primaryOwner: [{ funcionarioId: 'employee-1', name: 'Owner', emailMasked: 'o***@example.com', cargo: 'ADMIN', status: 'ATIVO' }],
      billingContact: [],
      securityContact: [],
    },
  };

  it('consulta management-state somente por GET com tenantId como query', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: managementState });

    await expect(superAdminService.getLifecycleNotificationRecipientManagementState('tenant-1')).resolves.toEqual(managementState);

    expect(api.get).toHaveBeenCalledWith(
      '/super-admin/entitlements/lifecycle-notifications/recipients/management-state',
      { params: { tenantId: 'tenant-1' } },
    );
    expect(api.post).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('atribui recipient no endpoint Super Admin com idempotencyKey', async () => {
    const response = { status: 'ASSIGNED', tenantId: 'tenant-1', assignmentId: 'assignment-1', role: 'BILLING_CONTACT', funcionarioId: 'employee-1', readiness: 'CONFIGURED_VALID' };
    (api.post as jest.Mock).mockResolvedValue({ data: response });

    await expect(superAdminService.assignLifecycleNotificationRecipient({
      tenantId: 'tenant-1',
      funcionarioId: 'employee-1',
      role: 'BILLING_CONTACT',
      idempotencyKey: 'key-1',
    })).resolves.toEqual(response);

    expect(api.post).toHaveBeenCalledWith('/super-admin/entitlements/lifecycle-notifications/recipients', {
      tenantId: 'tenant-1',
      funcionarioId: 'employee-1',
      role: 'BILLING_CONTACT',
      idempotencyKey: 'key-1',
    });
  });

  it('revoga recipient no endpoint Super Admin com assignment e role esperada', async () => {
    const response = { status: 'REVOKED', tenantId: 'tenant-1', assignmentId: 'assignment-1', role: 'PRIMARY_OWNER', funcionarioId: 'employee-1', readiness: 'NOT_CONFIGURED' };
    (api.post as jest.Mock).mockResolvedValue({ data: response });

    await expect(superAdminService.revokeLifecycleNotificationRecipient({
      tenantId: 'tenant-1',
      recipientAssignmentId: 'assignment-1',
      expectedRole: 'PRIMARY_OWNER',
      idempotencyKey: 'key-2',
    })).resolves.toEqual(response);

    expect(api.post).toHaveBeenCalledWith('/super-admin/entitlements/lifecycle-notifications/recipients/revoke', {
      tenantId: 'tenant-1',
      recipientAssignmentId: 'assignment-1',
      expectedRole: 'PRIMARY_OWNER',
      idempotencyKey: 'key-2',
    });
  });

  it('transfere primary owner no endpoint Super Admin com expected owner', async () => {
    const response = { status: 'TRANSFERRED', tenantId: 'tenant-1', previousOwnerAssignmentId: 'owner-1', newOwnerAssignmentId: 'owner-2', readiness: 'CONFIGURED_VALID' };
    (api.post as jest.Mock).mockResolvedValue({ data: response });

    await expect(superAdminService.transferPrimaryOwner({
      tenantId: 'tenant-1',
      newFuncionarioId: 'employee-2',
      expectedCurrentOwnerAssignmentId: 'owner-1',
      confirmation: 'TRANSFER_PRIMARY_OWNER',
      idempotencyKey: 'key-3',
    })).resolves.toEqual(response);

    expect(api.post).toHaveBeenCalledWith('/super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer', {
      tenantId: 'tenant-1',
      newFuncionarioId: 'employee-2',
      expectedCurrentOwnerAssignmentId: 'owner-1',
      confirmation: 'TRANSFER_PRIMARY_OWNER',
      idempotencyKey: 'key-3',
    });
  });

  it.each([
    ['readiness desconhecido', { ...managementState, readiness: { ...managementState.readiness, primaryOwner: { ...managementState.readiness.primaryOwner, readiness: 'UNKNOWN' } } }],
    ['assignment órfão com e-mail', { ...managementState, assignments: { ...managementState.assignments, securityContacts: [{ ...managementState.assignments.securityContacts[0], display: { name: null, cargo: null, status: null, emailMasked: 'x***@example.com' } }] } }],
    ['currentPrimaryOwnerAssignmentId ausente', { ...managementState, assignments: { primaryOwners: [], billingContacts: [], securityContacts: [] } }],
    ['arrays ausentes', { ...managementState, eligibleCandidates: { primaryOwner: [] } }],
    ['campo adicional inventado', { ...managementState, correctedByFrontend: true }],
  ])('rejeita contrato inválido: %s', async (_scenario, response) => {
    (api.get as jest.Mock).mockResolvedValue({ data: response });

    await expect(superAdminService.getLifecycleNotificationRecipientManagementState('tenant-1')).rejects.toBeDefined();
  });

  it('envia confirmação forte para criar autorização temporária', async () => {
    (api.post as jest.Mock).mockResolvedValue({ data: { activeAuthorization: { id: 'auth-1' } } });

    await superAdminService.authorizeHardDelete('tenant-1', {
      reason: 'Janela operacional aprovada',
      confirmationToken: 'tenant-slug',
      confirmText: 'AUTORIZAR HARD DELETE',
      expiresInMinutes: 15,
    });

    expect(api.post).toHaveBeenCalledWith('/super-admin/tenants/tenant-1/hard-delete/authorize', {
      reason: 'Janela operacional aprovada',
      confirmationToken: 'tenant-slug',
      confirmText: 'AUTORIZAR HARD DELETE',
      expiresInMinutes: 15,
    });
  });

  it('revoga autorização ativa sem chamar o DELETE final', async () => {
    (api.post as jest.Mock).mockResolvedValue({ data: { activeAuthorization: null } });

    await superAdminService.revokeHardDeleteAuthorization('tenant-1', {
      reason: 'Janela cancelada',
    });

    expect(api.post).toHaveBeenCalledWith('/super-admin/tenants/tenant-1/hard-delete/revoke', {
      reason: 'Janela cancelada',
    });
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('executa hard delete sem permitir retry automático do axios-retry', async () => {
    (api.delete as jest.Mock).mockRejectedValue(new Error('backend 500'));

    await expect(
      superAdminService.hardDeleteTenant(
        'tenant-1',
        'tenant-slug',
        'EXCLUIR DEFINITIVAMENTE',
        'Motivo operacional detalhado',
      ),
    ).rejects.toThrow('backend 500');

    expect(api.delete).toHaveBeenCalledTimes(1);
    expect(api.delete).toHaveBeenCalledWith('/super-admin/tenants/tenant-1/hard', {
      data: {
        confirmationToken: 'tenant-slug',
        confirmText: 'EXCLUIR DEFINITIVAMENTE',
        reason: 'Motivo operacional detalhado',
      },
      'axios-retry': { retries: 0 },
    });
  });
});
