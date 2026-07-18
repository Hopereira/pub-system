import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { Tenant, TenantPlano, TenantStatus } from '../../src/common/tenant/entities/tenant.entity';
import { TenantLifecycleNotificationRecipient } from '../../src/common/tenant/entities/tenant-lifecycle-notification-recipient.entity';
import { TenantLifecycleNotificationRecipientManagementService } from '../../src/common/tenant/services/tenant-lifecycle-notification-recipient-management.service';
import { TenantLifecycleNotificationRecipientObservabilityService } from '../../src/common/tenant/services/tenant-lifecycle-notification-recipient-observability.service';
import { AddTenantLifecycleNotificationRecipientManagement1752200000000 } from '../../src/database/migrations/1752200000000-AddTenantLifecycleNotificationRecipientManagement';
import { createPostgresIntegrationContext, PostgresIntegrationContext } from '../helpers/postgres-integration-context';

const actor = { id: randomUUID(), cargo: 'SUPER_ADMIN', requestId: 'recipient-management-postgres' };
const tenantAdminActor = { id: randomUUID(), cargo: 'ADMIN', requestId: 'recipient-management-postgres-admin' };
const tenantManagerActor = { id: randomUUID(), cargo: 'GERENTE', requestId: 'recipient-management-postgres-manager' };
const audit = { log: jest.fn().mockResolvedValue(undefined) } as any;
const service = (dataSource: DataSource) => new TenantLifecycleNotificationRecipientManagementService(dataSource, audit);

describe('TenantLifecycleNotificationRecipientManagement (PostgreSQL)', () => {
  let context: PostgresIntegrationContext;
  const tenantIds: string[] = []; const employeeIds: string[] = [];
  const createTenant = async () => { const id = randomUUID(); tenantIds.push(id); await context.observer.getRepository(Tenant).save({ id, nome: 'Recipient management', slug: `recipient-management-${id}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }); return id; };
  const employee = async (tenantId: string, cargo = 'ADMIN', status = 'ATIVO', email?: string) => { const id = randomUUID(); employeeIds.push(id); await context.observer.query(`INSERT INTO funcionarios (id,tenant_id,nome,email,senha,cargo,status) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, tenantId, 'Recipient', email ?? `${id}@example.test`, 'not-a-secret', cargo, status]); return id; };
  const activeOwners = (tenantId: string) => context.observer.query(`SELECT COUNT(*)::int AS active_count FROM tenant_lifecycle_notification_recipients WHERE tenant_id=$1 AND role='PRIMARY_OWNER' AND is_active=true`, [tenantId]);
  const events = (operationId: string) => context.observer.query(`SELECT COUNT(*)::int AS event_count FROM tenant_timeline_events WHERE source='TENANT_RECIPIENT_MANAGEMENT' AND source_id=$1`, [operationId]);
  const operationByKey = (tenantId: string, operation: string, key: string) => context.observer.query(`SELECT id FROM tenant_lifecycle_notification_recipient_operations WHERE tenant_id=$1 AND operation=$2 AND idempotency_key_hash=encode(digest($3,'sha256'),'hex')`, [tenantId, operation, key]);

  beforeAll(async () => { context = await createPostgresIntegrationContext(); const runner = context.observer.createQueryRunner(); await runner.connect(); try { await new AddTenantLifecycleNotificationRecipientManagement1752200000000().up(runner); } finally { if (!runner.isReleased) await runner.release(); } });
  afterAll(async () => { if (!context) return; try { await context.observer.query(`DELETE FROM tenant_timeline_events WHERE source='TENANT_RECIPIENT_MANAGEMENT' AND tenant_id=ANY($1::uuid[])`, [tenantIds]); await context.observer.query(`DELETE FROM tenant_lifecycle_notification_recipient_operations WHERE tenant_id=ANY($1::uuid[])`, [tenantIds]); await context.observer.query(`DELETE FROM tenant_lifecycle_notification_recipients WHERE tenant_id=ANY($1::uuid[])`, [tenantIds]); await context.observer.query(`DELETE FROM funcionarios WHERE id=ANY($1::uuid[])`, [employeeIds]); await context.observer.query(`DELETE FROM tenants WHERE id=ANY($1::uuid[])`, [tenantIds]); } finally { await context.cleanup(); } });

  it('assign/revoke validates policy, preserves history and does not write outbox', async () => {
    const tenantId = await createTenant(); const admin = await employee(tenantId); const gerente = await employee(tenantId, 'GERENTE'); const operational = await employee(tenantId, 'GARCOM'); const inactive = await employee(tenantId, 'ADMIN', 'INATIVO'); const foreignTenant = await createTenant(); const foreign = await employee(foreignTenant); const invalidEmail = await employee(tenantId, 'ADMIN', 'ATIVO', 'invalid'); const sut = service(context.observer);
    const assign = (funcionarioId: string, role: 'BILLING_CONTACT' | 'SECURITY_CONTACT', idempotencyKey: string) => sut.assignRecipient({ tenantId, funcionarioId, role, idempotencyKey }, actor);
    await expect(assign(admin, 'BILLING_CONTACT', 'billing-admin')).resolves.toMatchObject({ status: 'ASSIGNED' });
    await expect(assign(gerente, 'BILLING_CONTACT', 'billing-manager')).resolves.toMatchObject({ status: 'ASSIGNED' });
    await expect(assign(admin, 'SECURITY_CONTACT', 'security-admin')).resolves.toMatchObject({ status: 'ASSIGNED' });
    await expect(assign(gerente, 'SECURITY_CONTACT', 'security-manager')).rejects.toMatchObject({ response: { code: 'RECIPIENT_ROLE_NOT_ALLOWED' } });
    await expect(assign(operational, 'BILLING_CONTACT', 'operational')).rejects.toMatchObject({ response: { code: 'RECIPIENT_ROLE_NOT_ALLOWED' } });
    await expect(assign(inactive, 'BILLING_CONTACT', 'inactive')).rejects.toMatchObject({ response: { code: 'RECIPIENT_INACTIVE' } });
    await expect(assign(foreign, 'BILLING_CONTACT', 'foreign')).rejects.toMatchObject({ response: { code: 'RECIPIENT_TENANT_MISMATCH' } });
    await expect(assign(invalidEmail, 'BILLING_CONTACT', 'email')).rejects.toMatchObject({ response: { code: 'RECIPIENT_EMAIL_INVALID' } });
    const first = await assign(admin, 'BILLING_CONTACT', 'idempotent'); const second = await assign(admin, 'BILLING_CONTACT', 'idempotent'); expect(second).toEqual(first);
    await sut.revokeRecipient({ tenantId, recipientAssignmentId: first.assignmentId, expectedRole: 'BILLING_CONTACT', idempotencyKey: 'revoke' }, actor);
    const restored = await assign(admin, 'BILLING_CONTACT', 'restore'); expect(restored.assignmentId).toBe(first.assignmentId);
    expect(await context.observer.query(`SELECT revoked_at,revoked_by FROM tenant_lifecycle_notification_recipients WHERE id=$1`, [first.assignmentId])).toEqual([{ revoked_at: null, revoked_by: null }]);
    expect(await context.observer.query(`SELECT COUNT(*)::int AS count FROM tenant_lifecycle_notification_outbox WHERE tenant_id=$1`, [tenantId])).toEqual([{ count: 0 }]);
  });

  it('revokes primary owner through the generic transactional revoke flow', async () => {
    (audit.log as jest.Mock).mockClear();
    const tenantId = await createTenant(); const owner = await employee(tenantId); const foreignTenant = await createTenant(); const foreignOwner = await employee(foreignTenant); const sut = service(context.observer);
    const initial = await sut.transferPrimaryOwner({ tenantId, newFuncionarioId: owner, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `owner-initial-${randomUUID()}` }, actor);
    await sut.transferPrimaryOwner({ tenantId: foreignTenant, newFuncionarioId: foreignOwner, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `foreign-owner-${randomUUID()}` }, actor);
    const revokeInput = { tenantId, recipientAssignmentId: initial.newOwnerAssignmentId, expectedRole: 'PRIMARY_OWNER' as const, idempotencyKey: `revoke-owner-${randomUUID()}` };

    const revoked = await sut.revokeRecipient(revokeInput, actor);
    const replay = await sut.revokeRecipient(revokeInput, actor);

    expect(replay).toEqual(revoked);
    expect(revoked).toMatchObject({ status: 'REVOKED', tenantId, assignmentId: initial.newOwnerAssignmentId, role: 'PRIMARY_OWNER', funcionarioId: owner });
    expect(await activeOwners(tenantId)).toEqual([{ active_count: 0 }]);
    expect(await context.observer.query(`SELECT COUNT(*)::int AS count, bool_or(is_active) AS any_active, bool_and(revoked_at IS NOT NULL AND revoked_by=$2) AS revoked FROM tenant_lifecycle_notification_recipients WHERE id=$1`, [initial.newOwnerAssignmentId, actor.id])).toEqual([{ count: 1, any_active: false, revoked: true }]);
    const [operation] = await operationByKey(tenantId, 'REVOKE_RECIPIENT', revokeInput.idempotencyKey);
    expect(await events(operation.id)).toEqual([{ event_count: 1 }]);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ source: 'SUPER_ADMIN_RECIPIENT_MANAGEMENT', tenantId, entityName: 'tenant_lifecycle_notification_recipient', newData: expect.objectContaining({ operation: 'RECIPIENT_REVOKED', role: 'PRIMARY_OWNER', assignmentId: initial.newOwnerAssignmentId }) }));
    expect(JSON.stringify((audit.log as jest.Mock).mock.calls)).not.toMatch(/cpf|telefone|senha|token|hash|payload|@example\.test/i);
    await expect(sut.revokeRecipient({ ...revokeInput, expectedRole: 'BILLING_CONTACT', idempotencyKey: `role-mismatch-${randomUUID()}` }, actor)).rejects.toMatchObject({ response: { code: 'RECIPIENT_TENANT_MISMATCH' } });
    await expect(sut.revokeRecipient({ ...revokeInput, recipientAssignmentId: randomUUID(), idempotencyKey: `missing-${randomUUID()}` }, actor)).rejects.toMatchObject({ response: { code: 'RECIPIENT_ASSIGNMENT_NOT_FOUND' } });
    const foreign = await context.observer.query(`SELECT id FROM tenant_lifecycle_notification_recipients WHERE tenant_id=$1 AND role='PRIMARY_OWNER'`, [foreignTenant]);
    await expect(sut.revokeRecipient({ tenantId, recipientAssignmentId: foreign[0].id, expectedRole: 'PRIMARY_OWNER', idempotencyKey: `foreign-${randomUUID()}` }, actor)).rejects.toMatchObject({ response: { code: 'RECIPIENT_ASSIGNMENT_NOT_FOUND' } });
    await expect(sut.revokeRecipient({ ...revokeInput, idempotencyKey: `different-payload-${randomUUID()}` }, actor)).resolves.toMatchObject({ status: 'REVOKED' });
    await expect(sut.revokeRecipient({ ...revokeInput, expectedRole: 'SECURITY_CONTACT' }, actor)).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' } });

    const resolver = { resolveMany: jest.fn().mockResolvedValue([
      { tenantId, policy: 'PRIMARY_OWNER', resolved: false, recipients: [], blockers: ['PRIMARY_OWNER_NOT_DEFINED'], warnings: [], readiness: 'NOT_CONFIGURED', legacyResolutionActive: false },
      ...['BILLING_CONTACT', 'SECURITY_CONTACT', 'ALL_ACTIVE_ADMINS'].map((policy) => ({ tenantId, policy, resolved: false, recipients: [], blockers: [], warnings: [], readiness: 'NOT_CONFIGURED', legacyResolutionActive: false })),
    ]) };
    const funcionarios = { find: jest.fn().mockImplementation(({ where }: any) => context.observer.query(`SELECT id,nome,email,cargo,status FROM funcionarios WHERE tenant_id=$1`, [where.tenantId])) };
    const management = new TenantLifecycleNotificationRecipientObservabilityService(context.observer.getRepository(Tenant), context.observer.getRepository(TenantLifecycleNotificationRecipient), funcionarios as any, resolver as any);
    await expect(management.managementState(tenantId)).resolves.toMatchObject({ assignments: { primaryOwners: [], currentPrimaryOwnerAssignmentId: null }, readiness: { primaryOwner: { readiness: 'NOT_CONFIGURED', blockers: ['PRIMARY_OWNER_NOT_DEFINED'] } } });
  });

  it('uses the same transactional flow for tenant GERENTE mutations with tenant source', async () => {
    (audit.log as jest.Mock).mockClear();
    const tenantId = await createTenant(); const owner = await employee(tenantId); const billing = await employee(tenantId, 'GERENTE'); const security = await employee(tenantId); const sut = service(context.observer);

    const ownerResult = await sut.transferPrimaryOwner({ tenantId, newFuncionarioId: owner, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `manager-owner-${randomUUID()}` }, tenantManagerActor);
    const billingResult = await sut.assignRecipient({ tenantId, funcionarioId: billing, role: 'BILLING_CONTACT', idempotencyKey: `manager-billing-${randomUUID()}` }, tenantManagerActor);
    const securityResult = await sut.assignRecipient({ tenantId, funcionarioId: security, role: 'SECURITY_CONTACT', idempotencyKey: `manager-security-${randomUUID()}` }, tenantManagerActor);
    const revokedBilling = await sut.revokeRecipient({ tenantId, recipientAssignmentId: billingResult.assignmentId, expectedRole: 'BILLING_CONTACT', idempotencyKey: `manager-revoke-billing-${randomUUID()}` }, tenantManagerActor);
    const revokedSecurity = await sut.revokeRecipient({ tenantId, recipientAssignmentId: securityResult.assignmentId, expectedRole: 'SECURITY_CONTACT', idempotencyKey: `manager-revoke-security-${randomUUID()}` }, tenantManagerActor);
    const revokedOwner = await sut.revokeRecipient({ tenantId, recipientAssignmentId: ownerResult.newOwnerAssignmentId, expectedRole: 'PRIMARY_OWNER', idempotencyKey: `manager-revoke-owner-${randomUUID()}` }, tenantManagerActor);

    expect(ownerResult).toMatchObject({ status: 'TRANSFERRED', tenantId });
    expect(securityResult).toMatchObject({ status: 'ASSIGNED', tenantId, role: 'SECURITY_CONTACT' });
    expect(revokedBilling).toMatchObject({ status: 'REVOKED', tenantId, role: 'BILLING_CONTACT' });
    expect(revokedSecurity).toMatchObject({ status: 'REVOKED', tenantId, role: 'SECURITY_CONTACT' });
    expect(revokedOwner).toMatchObject({ status: 'REVOKED', tenantId, role: 'PRIMARY_OWNER' });
    expect(await activeOwners(tenantId)).toEqual([{ active_count: 0 }]);
    expect(await context.observer.query(`SELECT DISTINCT actor_type, metadata->>'source' AS metadata_source FROM tenant_timeline_events WHERE tenant_id=$1 AND actor_id=$2`, [tenantId, tenantManagerActor.id])).toEqual([{ actor_type: 'TENANT_ADMIN', metadata_source: 'TENANT_RECIPIENT_MANAGEMENT' }]);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ source: 'TENANT_RECIPIENT_MANAGEMENT', actorId: tenantManagerActor.id, tenantId }));
    expect(JSON.stringify((audit.log as jest.Mock).mock.calls)).not.toMatch(/cpf|telefone|senha|token|hash|payload|@example\.test/i);
  });

  it('serializes concurrent primary owner revocations with one effective timeline write', async () => {
    const tenantId = await createTenant(); const owner = await employee(tenantId); const initial = await service(context.observer).transferPrimaryOwner({ tenantId, newFuncionarioId: owner, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `concurrent-owner-${randomUUID()}` }, actor);
    const results = await Promise.allSettled([
      service(context.dataSourceA).revokeRecipient({ tenantId, recipientAssignmentId: initial.newOwnerAssignmentId, expectedRole: 'PRIMARY_OWNER', idempotencyKey: `revoke-a-${randomUUID()}` }, actor),
      service(context.dataSourceB).revokeRecipient({ tenantId, recipientAssignmentId: initial.newOwnerAssignmentId, expectedRole: 'PRIMARY_OWNER', idempotencyKey: `revoke-b-${randomUUID()}` }, actor),
    ]);

    expect(results).toEqual([expect.objectContaining({ status: 'fulfilled' }), expect.objectContaining({ status: 'fulfilled' })]);
    expect(await activeOwners(tenantId)).toEqual([{ active_count: 0 }]);
    expect(await context.observer.query(`SELECT COUNT(*)::int AS event_count FROM tenant_timeline_events WHERE tenant_id=$1 AND type='tenant_notification_recipient_revoked'`, [tenantId])).toEqual([{ event_count: 1 }]);
    expect(await context.observer.query(`SELECT COUNT(*)::int AS outbox_count FROM tenant_lifecycle_notification_outbox WHERE tenant_id=$1`, [tenantId])).toEqual([{ outbox_count: 0 }]);
  });

  it('revoking an owner transferred away does not revoke the replacement owner', async () => {
    const tenantId = await createTenant(); const first = await employee(tenantId); const second = await employee(tenantId); const sut = service(context.observer);
    const initial = await sut.transferPrimaryOwner({ tenantId, newFuncionarioId: first, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `first-owner-${randomUUID()}` }, actor);
    const replacement = await sut.transferPrimaryOwner({ tenantId, newFuncionarioId: second, expectedCurrentOwnerAssignmentId: initial.newOwnerAssignmentId, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `second-owner-${randomUUID()}` }, actor);

    await expect(sut.revokeRecipient({ tenantId, recipientAssignmentId: initial.newOwnerAssignmentId, expectedRole: 'PRIMARY_OWNER', idempotencyKey: `old-owner-revoke-${randomUUID()}` }, actor)).resolves.toMatchObject({ status: 'REVOKED', assignmentId: initial.newOwnerAssignmentId });

    expect(await activeOwners(tenantId)).toEqual([{ active_count: 1 }]);
    expect(await context.observer.query(`SELECT id FROM tenant_lifecycle_notification_recipients WHERE tenant_id=$1 AND role='PRIMARY_OWNER' AND is_active=true`, [tenantId])).toEqual([{ id: replacement.newOwnerAssignmentId }]);
  });

  it('serializes concurrent owner transfer, rolls back injected failure, and deduplicates retry', async () => {
    const tenantId = await createTenant(); const oldOwner = await employee(tenantId); const candidateA = await employee(tenantId); const candidateB = await employee(tenantId); const sut = service(context.dataSourceA);
    const initial = await sut.transferPrimaryOwner({ tenantId, newFuncionarioId: oldOwner, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: 'owner-initial' }, actor);
    const results = await Promise.allSettled([
      service(context.dataSourceA).transferPrimaryOwner({ tenantId, newFuncionarioId: candidateA, expectedCurrentOwnerAssignmentId: initial.newOwnerAssignmentId, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: 'owner-a' }, actor),
      service(context.dataSourceB).transferPrimaryOwner({ tenantId, newFuncionarioId: candidateB, expectedCurrentOwnerAssignmentId: initial.newOwnerAssignmentId, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: 'owner-b' }, actor),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1); expect(results.filter((result) => result.status === 'rejected')[0]).toMatchObject({ reason: { response: { code: 'PRIMARY_OWNER_EXPECTATION_MISMATCH' } } }); expect(await activeOwners(tenantId)).toEqual([{ active_count: 1 }]);
    const winner = results.find((result): result is PromiseFulfilledResult<any> => result.status === 'fulfilled')!.value;
    const [winnerOperation] = await context.observer.query(`SELECT id FROM tenant_lifecycle_notification_recipient_operations WHERE tenant_id=$1 AND idempotency_key_hash=encode(digest('owner-a','sha256'),'hex') OR tenant_id=$1 AND idempotency_key_hash=encode(digest('owner-b','sha256'),'hex') ORDER BY created_at DESC LIMIT 1`, [tenantId]);
    expect(await events(winnerOperation.id)).toEqual([{ event_count: 1 }]); expect(winner.newOwnerAssignmentId).toBeDefined();
    const failed = service(context.observer) as any; failed.testAfterPrimaryOwnerRevoked = async () => { throw new Error('test rollback after revoke'); };
    const current = await context.observer.query(`SELECT id,funcionario_id FROM tenant_lifecycle_notification_recipients WHERE tenant_id=$1 AND role='PRIMARY_OWNER' AND is_active=true`, [tenantId]);
    const replacement = current[0].funcionario_id === candidateA ? candidateB : candidateA;
    await expect(failed.transferPrimaryOwner({ tenantId, newFuncionarioId: replacement, expectedCurrentOwnerAssignmentId: current[0].id, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: 'owner-rollback' }, actor)).rejects.toThrow('test rollback after revoke');
    expect(await activeOwners(tenantId)).toEqual([{ active_count: 1 }]); expect(await context.observer.query(`SELECT revoked_at FROM tenant_lifecycle_notification_recipients WHERE id=$1`, [current[0].id])).toEqual([{ revoked_at: null }]);
    const retriedInput = { tenantId, funcionarioId: candidateA, role: 'BILLING_CONTACT' as const, idempotencyKey: 'retry-key' }; const retryOne = await sut.assignRecipient(retriedInput, actor); const retryTwo = await sut.assignRecipient(retriedInput, actor); expect(retryTwo).toEqual(retryOne);
    const [operation] = await context.observer.query(`SELECT id FROM tenant_lifecycle_notification_recipient_operations WHERE actor_id=$1 AND operation='ASSIGN_RECIPIENT' AND idempotency_key_hash=encode(digest('retry-key','sha256'),'hex')`, [actor.id]);
    expect(await context.observer.query(`SELECT COUNT(*)::int AS operation_count FROM tenant_lifecycle_notification_recipient_operations WHERE id=$1`, [operation.id])).toEqual([{ operation_count: 1 }]); expect(await events(operation.id)).toEqual([{ event_count: 1 }]);
    await expect(sut.assignRecipient({ ...retriedInput, role: 'SECURITY_CONTACT' }, actor)).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' } });
  });

  it('serializes concurrent GERENTE and SUPER_ADMIN owner transfer on the same tenant lock', async () => {
    const tenantId = await createTenant(); const oldOwner = await employee(tenantId); const adminCandidate = await employee(tenantId); const superCandidate = await employee(tenantId);
    const initial = await service(context.observer).transferPrimaryOwner({ tenantId, newFuncionarioId: oldOwner, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `mixed-initial-${randomUUID()}` }, actor);

    const results = await Promise.allSettled([
      service(context.dataSourceA).transferPrimaryOwner({ tenantId, newFuncionarioId: adminCandidate, expectedCurrentOwnerAssignmentId: initial.newOwnerAssignmentId, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `mixed-manager-${randomUUID()}` }, tenantManagerActor),
      service(context.dataSourceB).transferPrimaryOwner({ tenantId, newFuncionarioId: superCandidate, expectedCurrentOwnerAssignmentId: initial.newOwnerAssignmentId, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `mixed-super-${randomUUID()}` }, actor),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')[0]).toMatchObject({ reason: { response: { code: 'PRIMARY_OWNER_EXPECTATION_MISMATCH' } } });
    expect(await activeOwners(tenantId)).toEqual([{ active_count: 1 }]);
    expect(await context.observer.query(`SELECT COUNT(*)::int AS count FROM tenant_timeline_events WHERE tenant_id=$1 AND type='tenant_primary_owner_transferred'`, [tenantId])).toEqual([{ count: 2 }]);
  });

  it('serializes ADMIN and GERENTE owner transfers on the same tenant lock', async () => {
    const tenantId = await createTenant(); const oldOwner = await employee(tenantId); const candidateA = await employee(tenantId); const candidateB = await employee(tenantId);
    const initial = await service(context.observer).transferPrimaryOwner({ tenantId, newFuncionarioId: oldOwner, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `admin-lock-initial-${randomUUID()}` }, tenantAdminActor);

    const results = await Promise.allSettled([
      service(context.dataSourceA).transferPrimaryOwner({ tenantId, newFuncionarioId: candidateA, expectedCurrentOwnerAssignmentId: initial.newOwnerAssignmentId, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `admin-lock-a-${randomUUID()}` }, tenantAdminActor),
      service(context.dataSourceB).transferPrimaryOwner({ tenantId, newFuncionarioId: candidateB, expectedCurrentOwnerAssignmentId: initial.newOwnerAssignmentId, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `manager-lock-b-${randomUUID()}` }, tenantManagerActor),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')[0]).toMatchObject({ reason: { response: { code: 'PRIMARY_OWNER_EXPECTATION_MISMATCH' } } });
    expect(await activeOwners(tenantId)).toEqual([{ active_count: 1 }]);
  });

  it('classifies same actor and idempotency key across tenants as safe conservative conflict', async () => {
    const tenantA = await createTenant(); const tenantB = await createTenant(); const employeeA = await employee(tenantA); const employeeB = await employee(tenantB); const sut = service(context.observer);
    const key = `same-actor-cross-tenant-${randomUUID()}`;

    const first = await sut.assignRecipient({ tenantId: tenantA, funcionarioId: employeeA, role: 'BILLING_CONTACT', idempotencyKey: key }, tenantAdminActor);
    await expect(sut.assignRecipient({ tenantId: tenantB, funcionarioId: employeeB, role: 'BILLING_CONTACT', idempotencyKey: key }, tenantAdminActor)).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' } });

    expect(await context.observer.query(`SELECT COUNT(*)::int AS count FROM tenant_lifecycle_notification_recipients WHERE tenant_id=$1`, [tenantB])).toEqual([{ count: 0 }]);
    expect(await context.observer.query(`SELECT result_snapshot->>'tenantId' AS tenant_id FROM tenant_lifecycle_notification_recipient_operations WHERE actor_id=$1 AND operation='ASSIGN_RECIPIENT' AND idempotency_key_hash=encode(digest($2,'sha256'),'hex')`, [tenantAdminActor.id, key])).toEqual([{ tenant_id: first.tenantId }]);

    const otherActor = { ...tenantManagerActor, id: randomUUID() };
    await expect(sut.assignRecipient({ tenantId: tenantB, funcionarioId: employeeB, role: 'BILLING_CONTACT', idempotencyKey: key }, otherActor)).resolves.toMatchObject({ tenantId: tenantB, role: 'BILLING_CONTACT' });
  });
});
