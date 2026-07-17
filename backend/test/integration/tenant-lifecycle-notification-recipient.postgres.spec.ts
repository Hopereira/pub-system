import { randomUUID } from 'crypto';
import { Tenant, TenantPlano, TenantStatus } from '../../src/common/tenant/entities/tenant.entity';
import { TenantLifecycleNotificationRecipient, TenantNotificationRecipientRole } from '../../src/common/tenant/entities/tenant-lifecycle-notification-recipient.entity';
import { CreateTenantLifecycleNotificationRecipients1752100000000 } from '../../src/database/migrations/1752100000000-CreateTenantLifecycleNotificationRecipients';
import { createPostgresIntegrationContext, PostgresIntegrationContext } from '../helpers/postgres-integration-context';

const migration = new CreateTenantLifecycleNotificationRecipients1752100000000();
describe('TenantLifecycleNotificationRecipients (PostgreSQL)', () => {
  let context: PostgresIntegrationContext;
  const tenantIds: string[] = [];
  const employeeIds: string[] = [];
  const createTenant = async () => {
    const id = randomUUID(); tenantIds.push(id);
    await context.observer.getRepository(Tenant).save({ id, nome: 'Recipient Integration Test', slug: `recipient-${id}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE });
    return id;
  };
  const createEmployee = async (tenantId: string) => {
    const id = randomUUID(); employeeIds.push(id);
    await context.observer.query(`INSERT INTO funcionarios (id, tenant_id, nome, email, senha, cargo, status) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [id, tenantId, 'Recipient Admin', `${id}@example.test`, 'not-a-real-secret', 'ADMIN', 'ATIVO']);
    return id;
  };

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
    const runner = context.observer.createQueryRunner(); await runner.connect();
    try { if ((await runner.query(`SELECT to_regclass('public.tenant_lifecycle_notification_recipients') AS table`))[0].table) await migration.down(runner); await migration.up(runner); }
    finally { if (!runner.isReleased) await runner.release(); }
  });
  afterAll(async () => {
    if (!context) return;
    try { await context.observer.query(`DELETE FROM tenant_lifecycle_notification_recipients WHERE tenant_id = ANY($1::uuid[])`, [tenantIds]); } catch {}
    try { await context.observer.query(`DELETE FROM funcionarios WHERE id = ANY($1::uuid[])`, [employeeIds]); } catch {}
    try { await context.observer.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [tenantIds]); } finally { await context.cleanup(); }
  });

  it('is additive: up preserves existing tenant and creates zero backfill', async () => {
    const tenantId = await createTenant();
    expect(await context.observer.getRepository(TenantLifecycleNotificationRecipient).count()).toBe(0);
    expect(await context.observer.getRepository(Tenant).exist({ where: { id: tenantId } })).toBe(true);
  });
  it('rejects roles outside the explicit recipient policy', async () => {
    const tenantId = await createTenant(); const employeeId = await createEmployee(tenantId);
    await expect(context.observer.query(`INSERT INTO tenant_lifecycle_notification_recipients (tenant_id, role, funcionario_id) VALUES ($1,$2,$3)`, [tenantId, 'UNSUPPORTED_ROLE', employeeId])).rejects.toThrow();
  });
  it('enforces one active PRIMARY_OWNER concurrently but permits multiple billing/security contacts', async () => {
    const tenantId = await createTenant(); const [a, b, c] = await Promise.all([createEmployee(tenantId), createEmployee(tenantId), createEmployee(tenantId)]);
    const insert = (employeeId: string, role: TenantNotificationRecipientRole) => context.observer.query(`INSERT INTO tenant_lifecycle_notification_recipients (tenant_id, role, funcionario_id) VALUES ($1,$2,$3)`, [tenantId, role, employeeId]);
    const ownerResults = await Promise.allSettled([insert(a, TenantNotificationRecipientRole.PRIMARY_OWNER), insert(b, TenantNotificationRecipientRole.PRIMARY_OWNER)]);
    expect(ownerResults.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(ownerResults.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(await context.observer.getRepository(TenantLifecycleNotificationRecipient).countBy({ tenantId, role: TenantNotificationRecipientRole.PRIMARY_OWNER })).toBe(1);
    await insert(a, TenantNotificationRecipientRole.BILLING_CONTACT); await insert(b, TenantNotificationRecipientRole.BILLING_CONTACT); await insert(c, TenantNotificationRecipientRole.SECURITY_CONTACT);
    expect(await context.observer.getRepository(TenantLifecycleNotificationRecipient).countBy({ tenantId })).toBe(4);
  });
  it('permite substituir PRIMARY_OWNER depois da revogação e desfaz inserção parcial', async () => {
    const tenantId = await createTenant(); const [firstOwner, replacement] = await Promise.all([createEmployee(tenantId), createEmployee(tenantId)]);
    await context.observer.query(`INSERT INTO tenant_lifecycle_notification_recipients (tenant_id, role, funcionario_id) VALUES ($1,$2,$3)`, [tenantId, TenantNotificationRecipientRole.PRIMARY_OWNER, firstOwner]);
    await context.observer.query(`UPDATE tenant_lifecycle_notification_recipients SET is_active = false WHERE tenant_id = $1 AND role = $2`, [tenantId, TenantNotificationRecipientRole.PRIMARY_OWNER]);
    await context.observer.query(`INSERT INTO tenant_lifecycle_notification_recipients (tenant_id, role, funcionario_id) VALUES ($1,$2,$3)`, [tenantId, TenantNotificationRecipientRole.PRIMARY_OWNER, replacement]);
    expect(await context.observer.query(`SELECT count(*)::int AS count FROM tenant_lifecycle_notification_recipients WHERE tenant_id = $1 AND role = $2 AND is_active = true`, [tenantId, TenantNotificationRecipientRole.PRIMARY_OWNER])).toEqual([{ count: 1 }]);

    const runner = context.observer.createQueryRunner(); await runner.connect(); await runner.startTransaction();
    try {
      await runner.query(`INSERT INTO tenant_lifecycle_notification_recipients (tenant_id, role, funcionario_id) VALUES ($1,$2,$3)`, [tenantId, TenantNotificationRecipientRole.BILLING_CONTACT, firstOwner]);
      await runner.rollbackTransaction();
    } finally { if (runner.isTransactionActive) await runner.rollbackTransaction(); if (!runner.isReleased) await runner.release(); }
    expect(await context.observer.getRepository(TenantLifecycleNotificationRecipient).countBy({ tenantId, role: TenantNotificationRecipientRole.BILLING_CONTACT })).toBe(0);
  });
  it('removes configurable recipient rows when their tenant is deleted', async () => {
    const tenantId = await createTenant(); const employeeId = await createEmployee(tenantId);
    await context.observer.query(`INSERT INTO tenant_lifecycle_notification_recipients (tenant_id, role, funcionario_id) VALUES ($1,$2,$3)`, [tenantId, TenantNotificationRecipientRole.BILLING_CONTACT, employeeId]);
    await context.observer.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
    expect(await context.observer.getRepository(TenantLifecycleNotificationRecipient).countBy({ tenantId })).toBe(0);
  });
  it('enforces FKs and supports down/up without deleting historical tables', async () => {
    const tenantId = await createTenant(); const employeeId = await createEmployee(tenantId);
    await context.observer.query(`INSERT INTO tenant_lifecycle_notification_recipients (tenant_id, role, funcionario_id) VALUES ($1,$2,$3)`, [tenantId, TenantNotificationRecipientRole.PRIMARY_OWNER, employeeId]);
    await context.observer.query(`DELETE FROM funcionarios WHERE id = $1`, [employeeId]);
    expect(await context.observer.getRepository(TenantLifecycleNotificationRecipient).countBy({ tenantId })).toBe(0);
    const runner = context.observer.createQueryRunner(); await runner.connect();
    try { await migration.down(runner); expect((await context.observer.query(`SELECT to_regclass('public.tenant_lifecycle_notification_recipients') AS table`))[0].table).toBeNull(); expect(await context.observer.getRepository(Tenant).exist({ where: { id: tenantId } })).toBe(true); await migration.up(runner); }
    finally { if (!runner.isReleased) await runner.release(); }
  });
});
