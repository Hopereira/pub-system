import { randomUUID } from 'crypto';
import { Plan } from '../../src/modulos/plan/entities/plan.entity';
import {
  createPostgresIntegrationContext,
  PostgresIntegrationContext,
} from '../helpers/postgres-integration-context';

describe('PostgreSQL integration context', () => {
  let context: PostgresIntegrationContext;
  const fixtureId = randomUUID().replace(/-/g, '').slice(0, 20);
  const committedPlanCode = `ITC_COMMIT_${fixtureId}`;
  const rolledBackPlanCode = `ITC_ROLLBACK_${fixtureId}`;

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
  });

  afterAll(async () => {
    if (context) {
      await context.observer.getRepository(Plan).delete({
        code: committedPlanCode,
      });
      await context.observer.getRepository(Plan).delete({
        code: rolledBackPlanCode,
      });
      await context.cleanup();
    }
  });

  it('uses independent connections and exposes only committed writes', async () => {
    const connectionIds = await Promise.all([
      context.dataSourceA.query('SELECT pg_backend_pid() AS pid'),
      context.dataSourceB.query('SELECT pg_backend_pid() AS pid'),
      context.observer.query('SELECT pg_backend_pid() AS pid'),
    ]);
    expect(new Set(connectionIds.map(([row]) => row.pid)).size).toBe(3);

    const committedRunner = context.dataSourceA.createQueryRunner();
    await committedRunner.connect();
    await committedRunner.startTransaction();
    try {
      await committedRunner.manager.save(Plan, {
        code: committedPlanCode,
        name: 'Integration committed plan',
        isActive: true,
      });

      expect(await context.observer.getRepository(Plan).countBy({
        code: committedPlanCode,
      })).toBe(0);

      await committedRunner.commitTransaction();
    } finally {
      if (committedRunner.isTransactionActive) {
        await committedRunner.rollbackTransaction();
      }
      await committedRunner.release();
    }

    expect(await context.observer.getRepository(Plan).countBy({
      code: committedPlanCode,
    })).toBe(1);

    const rollbackRunner = context.dataSourceB.createQueryRunner();
    await rollbackRunner.connect();
    await rollbackRunner.startTransaction();
    try {
      await rollbackRunner.manager.save(Plan, {
        code: rolledBackPlanCode,
        name: 'Integration rolled back plan',
        isActive: true,
      });
      await rollbackRunner.rollbackTransaction();
    } finally {
      if (rollbackRunner.isTransactionActive) {
        await rollbackRunner.rollbackTransaction();
      }
      await rollbackRunner.release();
    }

    expect(await context.observer.getRepository(Plan).countBy({
      code: rolledBackPlanCode,
    })).toBe(0);
  });
});
