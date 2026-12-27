import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { Queue } from 'bullmq';
import { DataSource, In } from 'typeorm';
import { AuditService } from '../src/modulos/audit/audit.service';
import { AuditAction, AuditLog } from '../src/modulos/audit/entities/audit-log.entity';
import { assertSafeTestDatabase } from './helpers/assert-safe-test-database';

describe('Audit BullMQ tenant payload isolation (Op09, synthetic only)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let auditService: AuditService;
  let auditQueue: Queue;
  let queueAddSpy: jest.SpyInstance;
  let restoreRedisEnvironment: (() => void) | undefined;
  let tenantAId: string;
  let tenantBId: string;
  const queueJobIds: string[] = [];
  const requestIds: string[] = [];
  const slugSuffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    restoreRedisEnvironment = configureIsolatedTestRedis();
    assertSafeTestDatabase({
      nodeEnv: process.env.NODE_ENV,
      host: process.env.DB_HOST,
      database: process.env.DB_DATABASE,
      databaseUrl: process.env.DATABASE_URL,
    });

    // Load AppModule only after the Redis guard has replaced ambient settings.
    const { AppModule } = await import('../src/app.module');
    const { AUDIT_QUEUE } = await import('../src/queues/queues.module');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = app.get(DataSource);
    auditService = await app.resolve(AuditService);
    auditQueue = app.get<Queue>(getQueueToken(AUDIT_QUEUE));
    await auditQueue.waitUntilReady();
    queueAddSpy = jest.spyOn(auditQueue, 'add');

    const auditTenantColumn = await dataSource.query(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'audit_logs' AND column_name = 'tenant_id'`,
    );
    expect(auditTenantColumn).toEqual([{ is_nullable: 'YES' }]);

    const tenantA = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status)
       VALUES ('Op09 Audit Tenant A', $1, 'PRO', 'ATIVO') RETURNING id`,
      [`op09-audit-a-${slugSuffix}`],
    );
    tenantAId = tenantA[0].id;

    const tenantB = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status)
       VALUES ('Op09 Audit Tenant B', $1, 'PRO', 'ATIVO') RETURNING id`,
      [`op09-audit-b-${slugSuffix}`],
    );
    tenantBId = tenantB[0].id;
  }, 60000);

  afterAll(async () => {
    try {
      if (auditQueue && queueJobIds.length) {
        for (const queueJobId of queueJobIds) {
          const job = await auditQueue.getJob(queueJobId).catch(() => undefined);
          if (job) {
            const state = await job.getState().catch(() => 'unknown');
            if (state === 'active') {
              await waitForTerminalState(queueJobId, 10000).catch(() => undefined);
            }
            const settledJob = await auditQueue.getJob(queueJobId).catch(() => undefined);
            if (settledJob) {
              const settledState = await settledJob.getState().catch(() => 'unknown');
              if (settledState !== 'active') await settledJob.remove().catch(() => undefined);
            }
          }
        }
      }

      if (dataSource?.isInitialized) {
        if (requestIds.length) {
          await dataSource.getRepository(AuditLog).delete({ requestId: In(requestIds) });
        }
        const tenantIds = [tenantAId, tenantBId].filter(Boolean);
        if (tenantIds.length) {
          await dataSource.query('DELETE FROM tenants WHERE id = ANY($1::uuid[])', [tenantIds]);
        }
      }
      queueAddSpy?.mockRestore();
      if (app) await app.close();
    } finally {
      restoreRedisEnvironment?.();
    }
  }, 30000);

  async function enqueueTenantAudit(tenantId: string, marker: 'A' | 'B') {
    const actorId = randomUUID();
    const requestId = randomUUID();
    const email = `synthetic-audit-${marker}@tenant-${marker.toLowerCase()}.e2e.test`;
    const callIndex = queueAddSpy.mock.calls.length;
    requestIds.push(requestId);

    const result = await auditService.log({
      funcionario: { id: actorId, tenantId, email } as any,
      action: AuditAction.UPDATE,
      entityName: 'Op09TenantIsolationProbe',
      entityId: tenantId,
      newData: { marker },
      actorId,
      requestId,
      source: 'OP09_SYNTHETIC_E2E',
    });

    expect(result).toBeNull();
    expect(queueAddSpy.mock.calls).toHaveLength(callIndex + 1);
    const [, payload] = queueAddSpy.mock.calls[callIndex] as unknown as [
      string,
      Record<string, any>,
    ];
    expect(payload).toMatchObject({
      tenantId,
      actorId,
      funcionarioEmail: email,
      entityId: tenantId,
      requestId,
      newData: { marker },
    });
    const enqueueResult = queueAddSpy.mock.results[callIndex]?.value as Promise<{ id: string }> | undefined;
    if (!enqueueResult) throw new Error('Audit BullMQ enqueue did not return a job promise');
    const queuedJob = await enqueueResult;
    queueJobIds.push(queuedJob.id);

    const processedJob = await waitForTerminalState(queuedJob.id, 15000);
    expect(await processedJob.getState()).toBe('completed');
    expect(processedJob.data.tenantId).toBe(tenantId);
    expect(processedJob.data.requestId).toBe(requestId);
    const persistedAudit = await dataSource.getRepository(AuditLog).findOneByOrFail({ requestId });
    return { auditId: persistedAudit.id, actorId, email, marker };
  }

  async function waitForTerminalState(auditId: string, timeoutMs: number) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const job = await auditQueue.getJob(auditId);
      if (!job) throw new Error(`Audit BullMQ job ${auditId} disappeared before completion`);
      const state = await job.getState();
      if (state === 'completed') return job;
      if (state === 'failed') {
        throw new Error(`Audit BullMQ job failed: ${job.failedReason || 'unknown error'}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('Timed out waiting for the synthetic audit BullMQ job');
  }

  it('processes A and B audit jobs with tenant/actor data confined to each persisted row', async () => {
    const auditA = await enqueueTenantAudit(tenantAId, 'A');
    const auditB = await enqueueTenantAudit(tenantBId, 'B');
    const repository = dataSource.getRepository(AuditLog);

    const rowA = await repository.findOneByOrFail({ id: auditA.auditId });
    const rowB = await repository.findOneByOrFail({ id: auditB.auditId });
    expect(rowA).toMatchObject({
      tenantId: tenantAId,
      actorId: auditA.actorId,
      funcionarioEmail: auditA.email,
      entityId: tenantAId,
      newData: { marker: 'A' },
    });
    expect(rowB).toMatchObject({
      tenantId: tenantBId,
      actorId: auditB.actorId,
      funcionarioEmail: auditB.email,
      entityId: tenantBId,
      newData: { marker: 'B' },
    });

    const aRowsTaggedB = await repository.count({ where: { id: auditA.auditId, tenantId: tenantBId } });
    const bRowsTaggedA = await repository.count({ where: { id: auditB.auditId, tenantId: tenantAId } });
    expect(aRowsTaggedB).toBe(0);
    expect(bRowsTaggedA).toBe(0);
  }, 30000);
});

function configureIsolatedTestRedis(): () => void {
  const marker = process.env.OP41_TEST_REDIS_ISOLATED;
  const host = process.env.OP41_TEST_REDIS_HOST?.trim().toLowerCase();
  const portText = process.env.OP41_TEST_REDIS_PORT?.trim();
  const port = portText && /^\d+$/.test(portText) ? Number(portText) : Number.NaN;

  if (
    marker !== '1'
    || (host !== 'localhost' && host !== '127.0.0.1')
    || !Number.isInteger(port)
    || port < 1024
    || port > 65535
  ) {
    throw new Error(
      'Refusing to run Audit BullMQ E2E without OP41_TEST_REDIS_ISOLATED=1 and an explicit isolated loopback Redis host/port.',
    );
  }

  const previousRedisEnvironment = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => key.startsWith('REDIS_')),
  );
  const previousSocketIoRedisEnabled = process.env.SOCKET_IO_REDIS_ENABLED;

  // Only the validated test endpoint is exposed to AppModule, BullMQ, and cache providers.
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('REDIS_')) delete process.env[key];
  }
  process.env.REDIS_HOST = host;
  process.env.REDIS_PORT = String(port);
  process.env.SOCKET_IO_REDIS_ENABLED = 'false';

  return () => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('REDIS_')) delete process.env[key];
    }
    Object.assign(process.env, previousRedisEnvironment);
    if (previousSocketIoRedisEnabled === undefined) {
      delete process.env.SOCKET_IO_REDIS_ENABLED;
    } else {
      process.env.SOCKET_IO_REDIS_ENABLED = previousSocketIoRedisEnabled;
    }
  };
}
