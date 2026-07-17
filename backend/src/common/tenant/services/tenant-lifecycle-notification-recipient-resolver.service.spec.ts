import { FuncionarioStatus } from '../../../modulos/funcionario/enums/funcionario-status.enum';
import { TenantNotificationRecipientRole } from '../entities/tenant-lifecycle-notification-recipient.entity';
import { normalizeRecipientEmail, snapshotRecipient, TenantLifecycleNotificationRecipientResolver } from './tenant-lifecycle-notification-recipient-resolver.service';

const TENANT_A = '550e8400-e29b-41d4-a716-446655440001';
const TENANT_B = '550e8400-e29b-41d4-a716-446655440002';
const employee = (id: string, tenantId = TENANT_A, email = 'Admin@Example.com', status = FuncionarioStatus.ATIVO, cargo = 'ADMIN') => ({ id, tenantId, email, status, cargo });
const config = (role = TenantNotificationRecipientRole.PRIMARY_OWNER, funcionarioId = 'f1', tenantId = TENANT_A) => ({ tenantId, role, funcionarioId, isActive: true });

describe('TenantLifecycleNotificationRecipientResolver', () => {
  let configs: { find: jest.Mock };
  let funcionarios: { find: jest.Mock };
  let resolver: TenantLifecycleNotificationRecipientResolver;

  beforeEach(() => {
    configs = { find: jest.fn() };
    funcionarios = { find: jest.fn() };
    resolver = new TenantLifecycleNotificationRecipientResolver(configs as any, funcionarios as any);
  });

  function rows(recipientConfigs: any[], admins: any[], configured = admins) {
    configs.find.mockResolvedValue(recipientConfigs);
    funcionarios.find.mockResolvedValueOnce(admins).mockResolvedValueOnce(configured);
  }

  it('resolve PRIMARY_OWNER configurado sem escolher primeiro ADMIN', async () => {
    rows([config()], [employee('admin-ignored')], [employee('f1', TENANT_A, 'Owner@example.com')]);
    const result = await resolver.resolve({ tenantId: TENANT_A, recipientPolicy: TenantNotificationRecipientRole.PRIMARY_OWNER });
    expect(result).toMatchObject({ resolved: true, readiness: 'CONFIGURED_VALID' });
    expect(result.recipients[0]).toMatchObject({ funcionarioId: 'f1', emailNormalized: 'owner@example.com' });
  });

  it.each([
    [TenantNotificationRecipientRole.PRIMARY_OWNER, 'PRIMARY_OWNER_NOT_DEFINED'],
    [TenantNotificationRecipientRole.BILLING_CONTACT, 'BILLING_CONTACT_NOT_DEFINED'],
    [TenantNotificationRecipientRole.SECURITY_CONTACT, 'SECURITY_CONTACT_NOT_DEFINED'],
  ])('classifica %s ausente como NOT_CONFIGURED', async (role, blocker) => {
    rows([], [], []);
    await expect(resolver.resolve({ tenantId: TENANT_A, recipientPolicy: role })).resolves.toMatchObject({ resolved: false, readiness: 'NOT_CONFIGURED', blockers: [blocker] });
  });

  it('rejeita ambiguidade de PRIMARY_OWNER', async () => {
    rows([config(), config()], [], [employee('f1'), employee('f2')]);
    await expect(resolver.resolve({ tenantId: TENANT_A, recipientPolicy: TenantNotificationRecipientRole.PRIMARY_OWNER })).resolves.toMatchObject({ resolved: false, readiness: 'CONFIGURED_INVALID', blockers: ['MULTIPLE_PRIMARY_OWNERS'] });
  });

  it('bloqueia funcionário inativo, sem email válido ou de outro tenant', async () => {
    rows([config(TenantNotificationRecipientRole.BILLING_CONTACT)], [], [employee('f1', TENANT_A, 'owner@example.com', FuncionarioStatus.INATIVO)]);
    await expect(resolver.resolve({ tenantId: TENANT_A, recipientPolicy: TenantNotificationRecipientRole.BILLING_CONTACT })).resolves.toMatchObject({ blockers: ['RECIPIENT_INACTIVE'] });
    rows([config(TenantNotificationRecipientRole.BILLING_CONTACT)], [], [employee('f1', TENANT_A, 'invalid')]);
    await expect(resolver.resolve({ tenantId: TENANT_A, recipientPolicy: TenantNotificationRecipientRole.BILLING_CONTACT })).resolves.toMatchObject({ blockers: ['RECIPIENT_EMAIL_MISSING'] });
    rows([config(TenantNotificationRecipientRole.SECURITY_CONTACT)], [], [employee('f1', TENANT_B)]);
    await expect(resolver.resolve({ tenantId: TENANT_A, recipientPolicy: TenantNotificationRecipientRole.SECURITY_CONTACT })).resolves.toMatchObject({ blockers: ['RECIPIENT_TENANT_MISMATCH'] });
  });

  it('resolve ALL_ACTIVE_ADMINS com normalização, deduplicação e ordem determinística', async () => {
    rows([], [
      employee('a', TENANT_A, 'Z@Example.com'),
      employee('b', TENANT_A, ' z@example.com '),
      employee('c', TENANT_A, 'a@example.com'),
      employee('d', TENANT_B, 'other@example.com'),
      employee('e', TENANT_A, 'nope'),
      employee('manager', TENANT_A, 'manager@example.com', FuncionarioStatus.ATIVO, 'GERENTE'),
      employee('global', TENANT_A, 'global@example.com', FuncionarioStatus.ATIVO, 'SUPER_ADMIN'),
      employee('inactive', TENANT_A, 'inactive@example.com', FuncionarioStatus.INATIVO),
    ], []);
    const result = await resolver.resolve({ tenantId: TENANT_A, recipientPolicy: 'ALL_ACTIVE_ADMINS' });
    expect(result.recipients.map((recipient) => recipient.emailNormalized)).toEqual(['a@example.com', 'z@example.com']);
  });

  it('produz snapshot hash-only e não muta entrada', () => {
    const recipient = { source: 'CONFIGURED_ROLE' as const, role: TenantNotificationRecipientRole.PRIMARY_OWNER, funcionarioId: 'f1', emailNormalized: 'owner@example.com', active: true };
    const snapshot = snapshotRecipient(recipient);
    expect(snapshot).not.toHaveProperty('email');
    expect(JSON.stringify(snapshot)).not.toContain('owner@example.com');
    expect(recipient.emailNormalized).toBe('owner@example.com');
    expect(normalizeRecipientEmail(' Owner@Example.com ')).toBe('owner@example.com');
  });
});
