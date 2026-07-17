import { randomUUID } from 'crypto';
import { CreateTenantLifecycleNotificationOutbox1752000000000 } from '../../src/database/migrations/1752000000000-CreateTenantLifecycleNotificationOutbox';
import { Tenant, TenantPlano, TenantStatus } from '../../src/common/tenant/entities/tenant.entity';
import { LifecycleNotificationOutboxStatus, TenantLifecycleNotificationOutbox } from '../../src/common/tenant/entities/tenant-lifecycle-notification-outbox.entity';
import { TenantLifecycleNotificationDecision } from '../../src/common/tenant/services/tenant-lifecycle-notification-policy.util';
import { TenantLifecycleNotificationOutboxService } from '../../src/common/tenant/services/tenant-lifecycle-notification-outbox.service';
import { createPostgresIntegrationContext, PostgresIntegrationContext } from '../helpers/postgres-integration-context';

const migration = new CreateTenantLifecycleNotificationOutbox1752000000000();

function decision(tenantId: string, key = `outbox:${tenantId}:window`): TenantLifecycleNotificationDecision {
  return { mode: 'observe', shouldSend: false, tenantId, domain: 'TRIAL', type: 'TRIAL_ENDS_IN_3_DAYS', eligible: true, reason: 'WINDOW', blockers: [], sourceEventType: null, sourceEventId: null, occurredAt: null, scheduledFor: null, recipientPolicy: 'PRIMARY_OWNER', idempotencyKey: key, communicationExists: false, deliveryMode: 'OBSERVE_ONLY', idempotencyPersisted: false, timelineBacked: false, recipientResolved: false, evaluatedAt: new Date('2026-07-17T12:00:00.000Z') };
}

describe('TenantLifecycleNotificationOutbox (PostgreSQL)', () => {
  let context: PostgresIntegrationContext;
  let tenantId: string;
  const createdTenantIds: string[] = [];

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
    const runner = context.observer.createQueryRunner();
    await runner.connect();
    try {
      const [{ table }] = await runner.query(`SELECT to_regclass('public.tenant_lifecycle_notification_outbox') AS table`);
      if (table) await migration.down(runner);
      await migration.up(runner);
    } finally {
      if (!runner.isReleased) await runner.release();
    }
  });

  beforeEach(async () => {
    tenantId = randomUUID();
    createdTenantIds.push(tenantId);
    await context.observer.getRepository(Tenant).save({
      id: tenantId,
      nome: 'Outbox Integration Test',
      slug: `outbox-test-${tenantId}`,
      status: TenantStatus.ATIVO,
      plano: TenantPlano.FREE,
    });
  });

  afterEach(async () => {
    if (!context) return;
    try {
      await context.observer.query(`DELETE FROM tenant_lifecycle_notification_outbox WHERE tenant_id_snapshot = $1`, [tenantId]);
    } catch {
      // A failed migration scenario can remove the outbox table before cleanup.
    }
    try {
      await context.observer.getRepository(Tenant).delete({ id: tenantId });
    } catch {
      // Keep the primary test failure visible while making cleanup best effort.
    }
  });

  afterAll(async () => {
    if (!context) return;
    try {
      await context.observer.query(`DELETE FROM tenant_lifecycle_notification_outbox WHERE tenant_id_snapshot = ANY($1::uuid[])`, [createdTenantIds]);
    } catch {
      // The migration scenario may have removed the outbox table after a failed assertion.
    }
    try {
      await context.observer.getRepository(Tenant).delete(createdTenantIds);
    } catch {
      // Do not let best-effort cleanup obscure the primary test failure.
    } finally {
      await context.cleanup();
    }
  });

  it('runs up with an existing tenant, creates no backfill, constraints and indexes', async () => {
    expect((await context.observer.query(`SELECT to_regclass('public.tenant_lifecycle_notification_outbox') AS table`))[0].table).toBe('tenant_lifecycle_notification_outbox');
    expect(await context.observer.getRepository(TenantLifecycleNotificationOutbox).count()).toBe(0);
    const indexes = await context.observer.query(`SELECT indexname FROM pg_indexes WHERE tablename = 'tenant_lifecycle_notification_outbox'`);
    expect(indexes.map((row: { indexname: string }) => row.indexname)).toEqual(expect.arrayContaining(['ux_tlno_domain_type_idempotency_hash', 'idx_tlno_status_created_at', 'idx_tlno_domain_type', 'idx_tlno_tenant_id_snapshot', 'idx_tlno_source_event', 'idx_tlno_scheduled_for']));
    const fk = await context.observer.query(`SELECT confdeltype FROM pg_constraint WHERE conname = 'fk_tlno_tenant'`);
    expect(fk[0].confdeltype).toBe('n');
    await expect(context.observer.query(`INSERT INTO tenant_lifecycle_notification_outbox (tenant_id_snapshot, domain, type, idempotency_key_hash, status, recipient_policy, decision_snapshot) VALUES ($1, 'TRIAL', 'X', repeat('a', 64), 'READY', 'PRIMARY_OWNER', '{}')`, [tenantId])).rejects.toThrow();
  });

  it('enforces unique idempotency, concurrency and retry across independent connections', async () => {
    const a = new TenantLifecycleNotificationOutboxService(context.dataSourceA.getRepository(TenantLifecycleNotificationOutbox));
    const b = new TenantLifecycleNotificationOutboxService(context.dataSourceB.getRepository(TenantLifecycleNotificationOutbox));
    const input = decision(tenantId);
    const [first, second] = await Promise.all([a.recordDecisions([input]), b.recordDecisions([input])]);
    expect(first.insertedCount + second.insertedCount).toBe(1);
    expect(first.existingCount + second.existingCount).toBe(1);
    expect(await context.observer.getRepository(TenantLifecycleNotificationOutbox).count()).toBe(1);
    expect(await a.recordDecisions([input])).toMatchObject({ insertedCount: 0, existingCount: 1 });
  });

  it('rolls back an inserted intention and permits the same key afterwards', async () => {
    const input = decision(tenantId, `outbox:${tenantId}:rollback`);
    const runner = context.dataSourceA.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.manager.insert(TenantLifecycleNotificationOutbox, { tenantId, tenantIdSnapshot: tenantId, tenantSlugSnapshot: null, domain: input.domain, type: input.type, sourceEventType: null, sourceEventId: null, idempotencyKeyHash: 'b'.repeat(64), status: LifecycleNotificationOutboxStatus.PENDING_OBSERVE, recipientPolicy: input.recipientPolicy, scheduledFor: null, occurredAt: null, decisionSnapshot: { domain: input.domain, type: input.type, reason: input.reason, blockerCodes: [], sourceEventType: null, sourceEventId: null, scheduledFor: null, occurredAt: null, recipientPolicy: input.recipientPolicy, deliveryMode: input.deliveryMode, communicationExists: false, timelineBacked: false, evaluatedAt: input.evaluatedAt.toISOString() }, lastErrorCode: null });
      throw new Error('force rollback');
    } catch {
      await runner.rollbackTransaction();
    } finally {
      if (!runner.isReleased) await runner.release();
    }
    expect(await context.observer.getRepository(TenantLifecycleNotificationOutbox).count()).toBe(0);
    expect((await new TenantLifecycleNotificationOutboxService(context.dataSourceB.getRepository(TenantLifecycleNotificationOutbox)).recordDecisions([input])).insertedCount).toBe(1);
  });

  it('preserves the outbox snapshot and nulls tenant_id when a tenant is deleted', async () => {
    const service = new TenantLifecycleNotificationOutboxService(context.dataSourceA.getRepository(TenantLifecycleNotificationOutbox));
    await service.recordDecisions([decision(tenantId, `outbox:${tenantId}:delete`)]);
    const before = await context.observer.getRepository(TenantLifecycleNotificationOutbox).findOneByOrFail({ tenantIdSnapshot: tenantId });
    await context.observer.getRepository(Tenant).delete({ id: tenantId });
    const after = await context.observer.getRepository(TenantLifecycleNotificationOutbox).findOneByOrFail({ id: before.id });
    expect(after.tenantId).toBeNull();
    expect(after.tenantIdSnapshot).toBe(tenantId);
    expect(after.idempotencyKeyHash).toBe(before.idempotencyKeyHash);
    expect(after.decisionSnapshot).toEqual(before.decisionSnapshot);
    expect((after as unknown as Record<string, unknown>).idempotencyKey).toBeUndefined();
    expect(JSON.stringify(after.decisionSnapshot)).not.toMatch(/email|telefone|cpf|cnpj|token|cookie|metadata|stack/i);
  });

  it('supports down then a new up without retroactive rows', async () => {
    const runner = context.observer.createQueryRunner();
    await runner.connect();
    try {
      await migration.down(runner);
      expect((await context.observer.query(`SELECT to_regclass('public.tenant_lifecycle_notification_outbox') AS table`))[0].table).toBeNull();
      expect(await context.observer.getRepository(Tenant).exist({ where: { id: tenantId } })).toBe(true);
      await migration.up(runner);
      expect(await context.observer.getRepository(TenantLifecycleNotificationOutbox).count()).toBe(0);
    } finally {
      if (!runner.isReleased) await runner.release();
    }
  });
});
