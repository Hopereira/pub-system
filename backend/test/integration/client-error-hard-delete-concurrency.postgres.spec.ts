import { randomUUID } from 'crypto';
import { NotFoundException } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import {
  LifecycleType,
  Tenant,
  TenantPlano,
  TenantStatus,
} from '../../src/common/tenant/entities/tenant.entity';
import {
  HARD_DELETE_CONFIRM_TEXT_FULL,
  TenantDeletionService,
} from '../../src/common/tenant/services/tenant-deletion.service';
import { Funcionario } from '../../src/modulos/funcionario/entities/funcionario.entity';
import { Subscription } from '../../src/modulos/payment/entities/subscription.entity';
import { ClientErrorsService } from '../../src/modulos/client-errors/client-errors.service';
import { ClientErrorReport } from '../../src/modulos/client-errors/entities/client-error-report.entity';
import {
  createPostgresIntegrationContext,
  PostgresIntegrationContext,
} from '../helpers/postgres-integration-context';

type Fixture = { tenant: Tenant; reportMessage: string };

const actor = {
  id: 'integration-super-admin',
  email: 'integration-super-admin@example.test',
};

describe('ClientErrorsService / TenantDeletionService (PostgreSQL concurrency)', () => {
  let context: PostgresIntegrationContext;
  let fixture: Fixture;
  let cleanupStatements: string[];
  let controller: QueryRunner | undefined;

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
  });

  beforeEach(async () => {
    cleanupStatements = [];
    fixture = await createFixture();
  });

  afterEach(async () => {
    try {
      if (controller) {
        await controller.query('SELECT pg_advisory_unlock_all()');
        if (controller.isTransactionActive) await controller.rollbackTransaction();
        await controller.release();
      }
    } finally {
      controller = undefined;
      for (const statement of cleanupStatements) {
        await context.observer.query(statement);
      }
      await context.observer.query('DELETE FROM client_error_reports WHERE message = $1', [fixture.reportMessage]);
      await context.observer.query('DELETE FROM tenants WHERE id = $1', [fixture.tenant.id]);
    }
  });

  afterAll(async () => {
    await context.cleanup();
  });

  it('report-first: serializes the real report write, then anonymizes it after hard delete', async () => {
    const lockKey = advisoryKey();
    const names = temporaryNames('report_first');
    await holdAdvisoryLock(lockKey);
    await installReportInsertPause(names, lockKey);

    const reportService = createClientErrorsService();
    const deletionService = createDeletionService();
    const reportPromise = reportService.reportError(reportDto(fixture.reportMessage), tenantActor(fixture.tenant.id));

    await waitForLockWait('%INSERT INTO "client_error_reports"%');

    const deletePromise = deletionService.executeHardDelete(fixture.tenant.id, hardDeleteParams());
    await waitForLockWait('%FOR UPDATE%');

    await releaseAdvisoryLock(lockKey);
    const report = await reportPromise;
    await deletePromise;

    expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(0);
    const persisted = await context.observer.getRepository(ClientErrorReport).findOneByOrFail({ id: report.id });
    expect(persisted).toMatchObject({
      tenantId: null,
      funcionarioId: null,
      funcionarioEmail: null,
      funcionarioNome: null,
      role: null,
      supportTicketId: null,
      route: null,
      url: null,
      stack: null,
      component: null,
      errorType: null,
      frontendTraceId: null,
      requestId: null,
      apiUrl: null,
      userAgent: null,
      browser: null,
      os: null,
      metadata: null,
      message: '[anonymized after tenant hard delete]',
      severity: 'error',
      source: 'manual',
      apiMethod: 'POST',
      apiStatusCode: 500,
      occurrenceCount: 1,
    });
    expect(await orphanCount(fixture.tenant.id)).toBe(0);
  }, 30_000);

  it('delete-first: rejects the real tenant-scoped report after the locked tenant is committed deleted', async () => {
    const lockKey = advisoryKey();
    const names = temporaryNames('delete_first');
    await holdAdvisoryLock(lockKey);
    await installTenantDeletePause(names, lockKey);

    const deletionService = createDeletionService();
    const reportService = createClientErrorsService();
    const deletePromise = deletionService.executeHardDelete(fixture.tenant.id, hardDeleteParams());

    await waitForLockWait('%DELETE FROM "tenants"%');
    const reportPromise = reportService.reportError(reportDto(fixture.reportMessage), tenantActor(fixture.tenant.id));
    await waitForLockWait('%FOR SHARE%');

    await releaseAdvisoryLock(lockKey);
    await deletePromise;
    await expect(reportPromise).rejects.toBeInstanceOf(NotFoundException);

    expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(0);
    expect(await context.observer.getRepository(ClientErrorReport).countBy({ tenantId: fixture.tenant.id })).toBe(0);
    expect(await context.observer.query('SELECT 1 FROM client_error_reports WHERE message = $1', [fixture.reportMessage])).toHaveLength(0);
    expect(await orphanCount(fixture.tenant.id)).toBe(0);
  }, 30_000);

  function createClientErrorsService(): ClientErrorsService {
    const noopRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
    };
    return new ClientErrorsService(
      context.dataSourceA.getRepository(ClientErrorReport),
      noopRepository as any,
      { recordEvent: jest.fn() } as any,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      { autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined) } as any,
      context.dataSourceA,
    );
  }

  function createDeletionService(): TenantDeletionService {
    return new TenantDeletionService(
      context.dataSourceB.getRepository(Tenant),
      context.dataSourceB.getRepository(Funcionario),
      context.dataSourceB.getRepository(Subscription),
      context.dataSourceB,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      { recordEvent: jest.fn() } as any,
      {
        generateTenantStorageReport: jest.fn().mockResolvedValue({
          prefix: `tenants/${fixture.tenant.id}/`, objectCount: 0, totalBytes: 0, objects: [], blockedUnsafeObjects: [],
        }),
        deleteAllTenantFiles: jest.fn().mockResolvedValue({
          prefix: `tenants/${fixture.tenant.id}/`, objectCount: 0, deleted: 0, errors: [], totalBytes: 0,
        }),
      } as any,
      {
        assertActiveAuthorizationForHardDelete: jest.fn().mockResolvedValue(undefined),
        markAuthorizationUsedForHardDelete: jest.fn().mockResolvedValue(undefined),
      } as any,
    );
  }

  async function createFixture(): Promise<Fixture> {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 16);
    const tenant = await context.observer.getRepository(Tenant).save({
      nome: `Concurrency ${suffix}`,
      slug: `concurrency-${suffix}`,
      status: TenantStatus.SUSPENSO,
      plano: TenantPlano.FREE,
      lifecycleType: LifecycleType.NORMAL,
      scheduledDeletionAt: new Date(Date.now() - 60_000),
    });
    return { tenant, reportMessage: `integration-concurrency-${suffix}` };
  }

  function reportDto(message: string) {
    return {
      message,
      stack: 'stack with test user content',
      component: 'SensitiveComponent',
      severity: 'error',
      errorType: 'SensitiveErrorType',
      source: 'manual',
      route: '/private/route',
      url: 'https://example.test/private/route',
      frontendTraceId: 'trace-test-016i',
      requestId: 'request-test-016i',
      apiStatusCode: 500,
      apiUrl: 'https://api.example.test/private',
      apiMethod: 'POST',
      userAgent: 'test-agent',
      browser: 'test-browser',
      os: 'test-os',
      metadata: { email: 'test-user@example.test' },
    };
  }

  function tenantActor(tenantId: string) {
    return {
      tenantId,
      funcionarioId: randomUUID(),
      email: 'test-user@example.test',
      nome: 'Test User',
      cargo: 'MANAGER',
    };
  }

  function hardDeleteParams() {
    return {
      confirmationToken: fixture.tenant.slug,
      confirmText: HARD_DELETE_CONFIRM_TEXT_FULL,
      reason: 'Integration concurrency validation',
      actor,
    };
  }

  async function holdAdvisoryLock(lockKey: number): Promise<void> {
    controller = context.observer.createQueryRunner();
    await controller.connect();
    await controller.query('SELECT pg_advisory_lock($1)', [lockKey]);
  }

  async function releaseAdvisoryLock(lockKey: number): Promise<void> {
    await controller?.query('SELECT pg_advisory_unlock($1)', [lockKey]);
  }

  async function installReportInsertPause(names: TemporaryNames, lockKey: number): Promise<void> {
    await context.observer.query(`
      CREATE FUNCTION ${names.functionName}() RETURNS trigger AS $$
      BEGIN
        IF NEW.tenant_id = '${fixture.tenant.id}'::uuid THEN
          PERFORM pg_advisory_xact_lock(${lockKey});
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER ${names.triggerName}
      BEFORE INSERT ON client_error_reports
      FOR EACH ROW EXECUTE FUNCTION ${names.functionName}();
    `);
    cleanupStatements.push(`DROP TRIGGER IF EXISTS ${names.triggerName} ON client_error_reports;`);
    cleanupStatements.push(`DROP FUNCTION IF EXISTS ${names.functionName}();`);
  }

  async function installTenantDeletePause(names: TemporaryNames, lockKey: number): Promise<void> {
    await context.observer.query(`
      CREATE FUNCTION ${names.functionName}() RETURNS trigger AS $$
      BEGIN
        IF OLD.id = '${fixture.tenant.id}'::uuid THEN
          PERFORM pg_advisory_xact_lock(${lockKey});
        END IF;
        RETURN OLD;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER ${names.triggerName}
      BEFORE DELETE ON tenants
      FOR EACH ROW EXECUTE FUNCTION ${names.functionName}();
    `);
    cleanupStatements.push(`DROP TRIGGER IF EXISTS ${names.triggerName} ON tenants;`);
    cleanupStatements.push(`DROP FUNCTION IF EXISTS ${names.functionName}();`);
  }

  async function waitForLockWait(queryLike: string): Promise<void> {
    const timeoutAt = Date.now() + 10_000;
    while (Date.now() < timeoutAt) {
      const rows = await context.observer.query(`
        SELECT 1
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND wait_event_type = 'Lock'
          AND query ILIKE $1
      `, [queryLike]);
      if (rows.length) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`expected PostgreSQL lock wait was not observed for ${queryLike}`);
  }

  async function orphanCount(tenantId: string): Promise<number> {
    const rows = await context.observer.query(`
      SELECT COUNT(*)::int AS count
      FROM client_error_reports cer
      WHERE cer.tenant_id = $1
        AND NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = cer.tenant_id)
    `, [tenantId]);
    return rows[0].count;
  }
});

type TemporaryNames = { functionName: string; triggerName: string };

function temporaryNames(prefix: string): TemporaryNames {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 16);
  return {
    functionName: `integration_${prefix}_fn_${suffix}`,
    triggerName: `integration_${prefix}_trigger_${suffix}`,
  };
}

function advisoryKey(): number {
  return Math.floor(Math.random() * 2_000_000_000) + 1;
}
