import { BadRequestException } from '@nestjs/common';
import { TenantNotificationRecipientRole } from '../entities/tenant-lifecycle-notification-recipient.entity';
import { TenantLifecycleNotificationRecipientObservabilityService } from './tenant-lifecycle-notification-recipient-observability.service';

const TENANT_ID = '550e8400-e29b-41d4-a716-446655440001';
describe('TenantLifecycleNotificationRecipientObservabilityService', () => {
  const tenants = { find: jest.fn(), findOne: jest.fn() };
  const configs = { find: jest.fn() };
  const funcionarios = { find: jest.fn() };
  const resolver = { resolveMany: jest.fn() };
  const service = new TenantLifecycleNotificationRecipientObservabilityService(tenants as any, configs as any, funcionarios as any, resolver as any);
  beforeEach(() => jest.clearAllMocks());

  it('classifica tenant sem configuração como NOT_CONFIGURED sem PII', async () => {
    tenants.find.mockResolvedValue([{ id: TENANT_ID }]);
    resolver.resolveMany.mockResolvedValue([
      { tenantId: TENANT_ID, policy: TenantNotificationRecipientRole.PRIMARY_OWNER, resolved: false, recipients: [], blockers: ['PRIMARY_OWNER_NOT_DEFINED'], warnings: [], readiness: 'NOT_CONFIGURED' },
      { tenantId: TENANT_ID, policy: TenantNotificationRecipientRole.BILLING_CONTACT, resolved: false, recipients: [], blockers: ['BILLING_CONTACT_NOT_DEFINED'], warnings: [], readiness: 'NOT_CONFIGURED' },
      { tenantId: TENANT_ID, policy: TenantNotificationRecipientRole.SECURITY_CONTACT, resolved: false, recipients: [], blockers: ['SECURITY_CONTACT_NOT_DEFINED'], warnings: [], readiness: 'NOT_CONFIGURED' },
      { tenantId: TENANT_ID, policy: 'ALL_ACTIVE_ADMINS', resolved: false, recipients: [], blockers: ['NO_ACTIVE_ADMIN_RECIPIENTS'], warnings: [], readiness: 'NOT_CONFIGURED' },
    ]);
    const result = await service.preview();
    expect(result.summary).toMatchObject({ tenantCount: 1, tenantsWithoutPrimaryOwner: 1, tenantsUsingLegacyResolution: 1 });
    expect(result.items[0]).toMatchObject({ readiness: 'NOT_CONFIGURED', migrationStatus: 'LEGACY_ONLY', legacyResolutionActive: true });
    expect(JSON.stringify(result)).not.toMatch(/emailNormalized|"nome"|"telefone"/i);
    expect(resolver.resolveMany).toHaveBeenCalledTimes(1);
  });

  it('valida filtros sem alterar tenants', async () => {
    await expect(service.preview({ policy: 'INVALID' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.preview({ resolved: 'yes' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.preview({ blocker: 'x'.repeat(81) })).rejects.toBeInstanceOf(BadRequestException);
    expect(tenants.find).not.toHaveBeenCalled();
  });

  it('retorna estado gerenciável sem hashes, em ordem estável e somente com candidatos aceitos pelas mutações', async () => {
    tenants.findOne.mockResolvedValue({ id: TENANT_ID });
    const rows = [
      { id: 'b', funcionarioId: 'f-b', role: 'BILLING_CONTACT', assignedAt: new Date('2026-07-17T12:00:00.000Z') },
      { id: 'a', funcionarioId: 'f-a', role: 'PRIMARY_OWNER', assignedAt: new Date('2026-07-17T11:00:00.000Z') },
      { id: 'c', funcionarioId: 'f-c', role: 'BILLING_CONTACT', assignedAt: new Date('2026-07-17T13:00:00.000Z') },
    ];
    configs.find.mockResolvedValue(rows);
    funcionarios.find.mockResolvedValue([
      { id: 'f-a', nome: 'Ana', email: 'ana@example.test', cargo: 'ADMIN', status: 'ATIVO' },
      { id: 'f-b', nome: 'Álvaro', email: 'alvaro@example.test', cargo: 'ADMIN', status: 'ATIVO' },
      { id: 'f-c', nome: 'Bruno', email: 'bruno@example.test', cargo: 'GERENTE', status: 'ATIVO' },
      { id: 'admin', nome: 'Admin', email: 'admin@example.test', cargo: 'ADMIN', status: 'ATIVO' },
      { id: 'manager', nome: 'Manager', email: 'manager@example.test', cargo: 'GERENTE', status: 'ATIVO' },
      { id: 'inactive', nome: 'Inactive', email: 'inactive@example.test', cargo: 'ADMIN', status: 'INATIVO' },
    ]);
    resolver.resolveMany.mockResolvedValue([
      ...[TenantNotificationRecipientRole.PRIMARY_OWNER, TenantNotificationRecipientRole.BILLING_CONTACT, TenantNotificationRecipientRole.SECURITY_CONTACT].map((policy) => ({ tenantId: TENANT_ID, policy, resolved: true, recipients: [{ source: 'CONFIGURED_ROLE' }], blockers: [], warnings: [], readiness: 'CONFIGURED_VALID', legacyResolutionActive: false })),
      { tenantId: TENANT_ID, policy: 'ALL_ACTIVE_ADMINS', resolved: true, recipients: [{ source: 'ALL_ACTIVE_ADMINS' }], blockers: [], warnings: [], readiness: 'CONFIGURED_VALID', legacyResolutionActive: false },
    ]);

    const result = await service.managementState(TENANT_ID);

    expect(result.assignments.primaryOwners).toEqual([expect.objectContaining({ assignmentId: 'a', funcionarioId: 'f-a', role: 'PRIMARY_OWNER', isActive: true, recipientState: 'RESOLVED' })]);
    expect(result.assignments.currentPrimaryOwnerAssignmentId).toBe('a');
    expect(result.assignments.billingContacts.map((item) => item.assignmentId)).toEqual(['b', 'c']);
    expect(result.eligibleCandidates.primaryOwner.map((item) => item.funcionarioId)).toEqual(['admin', 'f-b', 'f-a']);
    expect(result.eligibleCandidates.billingContact.map((item) => item.funcionarioId)).toEqual(['admin', 'f-b', 'f-a', 'f-c', 'manager']);
    expect(result.readiness).toEqual(expect.objectContaining({ primaryOwner: expect.any(Object), allActiveAdmins: expect.any(Object) }));
    expect(JSON.stringify(result)).not.toMatch(/cpf|telefone|senha|token|hash|payload|recipientReferenceHashes/i);
  });

  it('retorna owner nulo, contatos vazios e readiness legado quando não há assignments', async () => {
    tenants.findOne.mockResolvedValue({ id: TENANT_ID });
    configs.find.mockResolvedValue([]); funcionarios.find.mockResolvedValue([]);
    resolver.resolveMany.mockResolvedValue([TenantNotificationRecipientRole.PRIMARY_OWNER, TenantNotificationRecipientRole.BILLING_CONTACT, TenantNotificationRecipientRole.SECURITY_CONTACT, 'ALL_ACTIVE_ADMINS'].map((policy) => ({ tenantId: TENANT_ID, policy, resolved: false, recipients: [], blockers: [`${policy}_NOT_DEFINED`], warnings: [], readiness: 'NOT_CONFIGURED', legacyResolutionActive: false })));

    const result = await service.managementState(TENANT_ID);

    expect(result.assignments).toEqual({ primaryOwners: [], currentPrimaryOwnerAssignmentId: null, billingContacts: [], securityContacts: [] });
    expect(result.readiness.primaryOwner).toMatchObject({ readiness: 'NOT_CONFIGURED', blockers: ['PRIMARY_OWNER_NOT_DEFINED'] });
    expect(configs.find).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: TENANT_ID, isActive: true } }));
  });

  it('não retorna assignment revogado, mantendo o assignment ativo equivalente', async () => {
    tenants.findOne.mockResolvedValue({ id: TENANT_ID });
    const assignments = [
      { id: 'billing-active', tenantId: TENANT_ID, funcionarioId: 'active', role: 'BILLING_CONTACT', isActive: true, revokedAt: null, assignedAt: new Date('2026-07-17T11:00:00.000Z') },
      { id: 'billing-revoked', tenantId: TENANT_ID, funcionarioId: 'revoked', role: 'BILLING_CONTACT', isActive: false, revokedAt: new Date('2026-07-17T12:00:00.000Z'), assignedAt: new Date('2026-07-17T10:00:00.000Z') },
    ];
    configs.find.mockImplementation(({ where }: any) => Promise.resolve(assignments.filter((assignment) => assignment.tenantId === where.tenantId && assignment.isActive === where.isActive)));
    funcionarios.find.mockResolvedValue([
      { id: 'active', nome: 'Ativo', email: 'active@example.test', cargo: 'ADMIN', status: 'ATIVO' },
      { id: 'revoked', nome: 'Revogado', email: 'revoked@example.test', cargo: 'ADMIN', status: 'ATIVO' },
    ]);
    resolver.resolveMany.mockResolvedValue([
      ...[TenantNotificationRecipientRole.PRIMARY_OWNER, TenantNotificationRecipientRole.SECURITY_CONTACT, 'ALL_ACTIVE_ADMINS'].map((policy) => ({ tenantId: TENANT_ID, policy, resolved: false, recipients: [], blockers: [], warnings: [], readiness: 'NOT_CONFIGURED', legacyResolutionActive: false })),
      { tenantId: TENANT_ID, policy: TenantNotificationRecipientRole.BILLING_CONTACT, resolved: true, recipients: [{ source: 'CONFIGURED_ROLE' }], blockers: [], warnings: [], readiness: 'CONFIGURED_VALID', legacyResolutionActive: false },
    ]);

    const result = await service.managementState(TENANT_ID);

    expect(result.assignments.billingContacts.map((item) => item.assignmentId)).toEqual(['billing-active']);
    expect(result.assignments.billingContacts.map((item) => item.assignmentId)).not.toContain('billing-revoked');
    expect(result.readiness.billingContact).toMatchObject({ recipientCount: 1, readiness: 'CONFIGURED_VALID' });
  });

  it('preserva todos os PRIMARY_OWNER conflitantes sem indicar owner corrente', async () => {
    tenants.findOne.mockResolvedValue({ id: TENANT_ID });
    configs.find.mockResolvedValue([
      { id: 'owner-b', funcionarioId: 'f-b', role: 'PRIMARY_OWNER', assignedAt: new Date('2026-07-17T12:00:00.000Z') },
      { id: 'owner-a', funcionarioId: 'f-a', role: 'PRIMARY_OWNER', assignedAt: new Date('2026-07-17T11:00:00.000Z') },
    ]);
    funcionarios.find.mockResolvedValue([
      { id: 'f-a', nome: 'Ana', email: 'ana@example.test', cargo: 'ADMIN', status: 'ATIVO' },
      { id: 'f-b', nome: 'Bruno', email: 'bruno@example.test', cargo: 'ADMIN', status: 'ATIVO' },
    ]);
    resolver.resolveMany.mockResolvedValue([
      { tenantId: TENANT_ID, policy: 'PRIMARY_OWNER', resolved: false, recipients: [], blockers: ['MULTIPLE_PRIMARY_OWNERS'], warnings: [], readiness: 'CONFIGURED_INVALID', legacyResolutionActive: false },
      ...[TenantNotificationRecipientRole.BILLING_CONTACT, TenantNotificationRecipientRole.SECURITY_CONTACT, 'ALL_ACTIVE_ADMINS'].map((policy) => ({ tenantId: TENANT_ID, policy, resolved: true, recipients: [], blockers: [], warnings: [], readiness: 'CONFIGURED_VALID', legacyResolutionActive: false })),
    ]);

    const result = await service.managementState(TENANT_ID);

    expect(result.assignments.primaryOwners.map((item) => item.assignmentId)).toEqual(['owner-a', 'owner-b']);
    expect(result.assignments.currentPrimaryOwnerAssignmentId).toBeNull();
    expect(result.readiness.primaryOwner).toMatchObject({ readiness: 'CONFIGURED_INVALID', blockers: ['MULTIPLE_PRIMARY_OWNERS'] });
  });

  it('preserva assignment órfão sem PII e mantém readiness inválido', async () => {
    tenants.findOne.mockResolvedValue({ id: TENANT_ID });
    configs.find.mockResolvedValue([{ id: 'orphan', funcionarioId: 'missing', role: 'SECURITY_CONTACT', assignedAt: new Date('2026-07-17T11:00:00.000Z') }]);
    funcionarios.find.mockResolvedValue([]);
    resolver.resolveMany.mockResolvedValue([TenantNotificationRecipientRole.PRIMARY_OWNER, TenantNotificationRecipientRole.BILLING_CONTACT, TenantNotificationRecipientRole.SECURITY_CONTACT, 'ALL_ACTIVE_ADMINS'].map((policy) => ({ tenantId: TENANT_ID, policy, resolved: false, recipients: [], blockers: policy === TenantNotificationRecipientRole.SECURITY_CONTACT ? ['RECIPIENT_TENANT_MISMATCH'] : [], warnings: [], readiness: policy === TenantNotificationRecipientRole.SECURITY_CONTACT ? 'CONFIGURED_INVALID' : 'NOT_CONFIGURED', legacyResolutionActive: false })));

    const result = await service.managementState(TENANT_ID);

    expect(result.assignments.securityContacts).toEqual([expect.objectContaining({ assignmentId: 'orphan', funcionarioId: 'missing', recipientState: 'MISSING_FUNCIONARIO', display: { name: null, cargo: null, status: null } })]);
    expect(result.readiness.securityContact.readiness).toBe('CONFIGURED_INVALID');
    expect(JSON.stringify(result.assignments.securityContacts)).not.toMatch(/email|cpf|telefone|senha|token/i);
  });

  it.each([
    [null, undefined], [undefined, undefined], ['', undefined], ['a@', undefined], ['sem-arroba', undefined], ['ana@example.test', 'a***@example.test'], ['a@example.test', 'a***@example.test'],
  ])('mascara email com segurança: %p', (email, expected) => {
    expect(() => (service as any).maskEmail(email)).not.toThrow();
    expect((service as any).maskEmail(email)).toBe(expected);
    if (expected) expect((service as any).maskEmail(email)).not.toBe(email);
  });
});
