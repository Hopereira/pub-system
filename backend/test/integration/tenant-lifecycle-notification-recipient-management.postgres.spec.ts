import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { Tenant, TenantPlano, TenantStatus } from '../../src/common/tenant/entities/tenant.entity';
import { TenantLifecycleNotificationRecipientManagementService } from '../../src/common/tenant/services/tenant-lifecycle-notification-recipient-management.service';
import { AddTenantLifecycleNotificationRecipientManagement1752200000000 } from '../../src/database/migrations/1752200000000-AddTenantLifecycleNotificationRecipientManagement';
import { createPostgresIntegrationContext, PostgresIntegrationContext } from '../helpers/postgres-integration-context';

const actor = { id: randomUUID(), requestId: 'recipient-management-postgres' };
const audit = { log: jest.fn().mockResolvedValue(undefined) } as any;
const service = (dataSource: DataSource) => new TenantLifecycleNotificationRecipientManagementService(dataSource, audit);

describe('TenantLifecycleNotificationRecipientManagement (PostgreSQL)', () => {
  let context: PostgresIntegrationContext;
  const tenantIds: string[] = []; const employeeIds: string[] = [];
  const createTenant = async () => { const id = randomUUID(); tenantIds.push(id); await context.observer.getRepository(Tenant).save({ id, nome: 'Recipient management', slug: `recipient-management-${id}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }); return id; };
  const employee = async (tenantId: string, cargo = 'ADMIN', status = 'ATIVO', email?: string) => { const id = randomUUID(); employeeIds.push(id); await context.observer.query(`INSERT INTO funcionarios (id,tenant_id,nome,email,senha,cargo,status) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, tenantId, 'Recipient', email ?? `${id}@example.test`, 'not-a-secret', cargo, status]); return id; };
  const activeOwners = (tenantId: string) => context.observer.query(`SELECT COUNT(*)::int AS active_count FROM tenant_lifecycle_notification_recipients WHERE tenant_id=$1 AND role='PRIMARY_OWNER' AND is_active=true`, [tenantId]);
  const events = (operationId: string) => context.observer.query(`SELECT COUNT(*)::int AS event_count FROM tenant_timeline_events WHERE source='TENANT_RECIPIENT_MANAGEMENT' AND source_id=$1`, [operationId]);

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
});
