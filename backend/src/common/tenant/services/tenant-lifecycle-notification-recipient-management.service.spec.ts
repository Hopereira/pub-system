import { BadRequestException } from '@nestjs/common';
import { TenantLifecycleNotificationRecipientManagementService } from './tenant-lifecycle-notification-recipient-management.service';

describe('TenantLifecycleNotificationRecipientManagementService', () => {
  const employee = (overrides: Record<string, unknown> = {}) => ({ id: 'employee', tenant_id: 'tenant', cargo: 'ADMIN', status: 'ATIVO', email: 'admin@example.test', ...overrides });
  const validate = async (value: Record<string, unknown>, role: any, tenantId = 'tenant') => {
    const sut = new TenantLifecycleNotificationRecipientManagementService({} as any, { log: jest.fn() } as any) as any;
    return sut.validateEmployee({ query: jest.fn().mockResolvedValue([value]) }, tenantId, 'employee', role);
  };

  it.each([
    ['billing ADMIN', employee(), 'BILLING_CONTACT', undefined],
    ['billing GERENTE', employee({ cargo: 'GERENTE' }), 'BILLING_CONTACT', undefined],
    ['security ADMIN', employee(), 'SECURITY_CONTACT', undefined],
    ['security GERENTE', employee({ cargo: 'GERENTE' }), 'SECURITY_CONTACT', 'RECIPIENT_ROLE_NOT_ALLOWED'],
    ['operational', employee({ cargo: 'GARCOM' }), 'BILLING_CONTACT', 'RECIPIENT_ROLE_NOT_ALLOWED'],
    ['inactive', employee({ status: 'INATIVO' }), 'BILLING_CONTACT', 'RECIPIENT_INACTIVE'],
    ['wrong tenant', employee({ tenant_id: 'other' }), 'BILLING_CONTACT', 'RECIPIENT_TENANT_MISMATCH'],
    ['invalid email', employee({ email: 'invalid' }), 'BILLING_CONTACT', 'RECIPIENT_EMAIL_INVALID'],
  ])('%s follows the recipient policy', async (_name, value: any, role: any, code?: string) => {
    if (!code) await expect(validate(value, role)).resolves.toBeUndefined();
    else await expect(validate(value, role)).rejects.toMatchObject({ response: { code } });
  });

  it('requires explicit primary owner confirmation before any transaction', async () => {
    const transaction = jest.fn(); const sut = new TenantLifecycleNotificationRecipientManagementService({ transaction } as any, { log: jest.fn() } as any);
    await expect(sut.transferPrimaryOwner({ tenantId: 'tenant', newFuncionarioId: 'employee', confirmation: 'wrong' as any, idempotencyKey: 'key' }, { id: 'actor', cargo: 'SUPER_ADMIN' })).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('revokes PRIMARY_OWNER through the existing idempotent transaction', async () => {
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 'tenant' }])
      .mockResolvedValueOnce([{ id: 'operation' }])
      .mockResolvedValueOnce([{ id: 'tenant' }])
      .mockResolvedValueOnce([{ id: 'assignment', role: 'PRIMARY_OWNER', funcionario_id: 'employee', is_active: true }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]) };
    const transaction = jest.fn((fn) => fn(manager));
    const audit = { log: jest.fn() };
    const sut = new TenantLifecycleNotificationRecipientManagementService({ transaction } as any, audit as any);

    await expect(sut.revokeRecipient({ tenantId: 'tenant', recipientAssignmentId: 'assignment', expectedRole: 'PRIMARY_OWNER', idempotencyKey: 'key' }, { id: 'actor', cargo: 'SUPER_ADMIN', requestId: 'request' })).resolves.toEqual({
      status: 'REVOKED',
      tenantId: 'tenant',
      assignmentId: 'assignment',
      role: 'PRIMARY_OWNER',
      funcionarioId: 'employee',
      readiness: 'CONFIGURED_VALID',
    });

    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE tenant_lifecycle_notification_recipients SET is_active=false'), ['assignment', 'actor']);
    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO tenant_timeline_events'), expect.arrayContaining(['tenant_notification_recipient_revoked', 'tenant', 'actor', 'operation', 'request']));
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ source: 'SUPER_ADMIN', newData: { operation: 'RECIPIENT_REVOKED', role: 'PRIMARY_OWNER', assignmentId: 'assignment' } }));
  });

  it('rejects direct service mutation without SUPER_ADMIN actor', async () => {
    const transaction = jest.fn(); const sut = new TenantLifecycleNotificationRecipientManagementService({ transaction } as any, { log: jest.fn() } as any);
    await expect(sut.revokeRecipient({ tenantId: 'tenant', recipientAssignmentId: 'assignment', expectedRole: 'PRIMARY_OWNER', idempotencyKey: 'key' }, { id: 'actor', cargo: 'ADMIN' })).rejects.toMatchObject({ response: { code: 'SUPER_ADMIN_REQUIRED' } });
    expect(transaction).not.toHaveBeenCalled();
  });
});
