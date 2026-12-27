import { AddComandaDataFechamento1797379200000 } from '../../src/database/migrations/1797379200000-AddComandaDataFechamento';
import { createPostgresIntegrationContext, PostgresIntegrationContext } from '../helpers/postgres-integration-context';

describe('AddComandaDataFechamento migration (PostgreSQL)', () => {
  let context: PostgresIntegrationContext;

  beforeAll(async () => {
    // This helper rejects DATABASE_URL and non-test hosts/databases before connecting.
    context = await createPostgresIntegrationContext();
  });

  afterAll(async () => {
    await context?.cleanup();
  });

  it('adds a nullable column and leaves pre-existing rows NULL, then rolls back all DDL', async () => {
    const runner = context.observer.createQueryRunner();
    let connected = false;

    try {
      await runner.connect();
      connected = true;
      await runner.startTransaction();

      const before = await runner.query('SELECT COUNT(*)::int AS count FROM "comandas"');
      await runner.query('ALTER TABLE "comandas" DROP COLUMN IF EXISTS "dataFechamento"');

      await new AddComandaDataFechamento1797379200000().up(runner);

      const column = await runner.query(`
        SELECT is_nullable
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'comandas'
          AND column_name = 'dataFechamento'
      `);
      expect(column).toEqual([{ is_nullable: 'YES' }]);

      const after = await runner.query(`
        SELECT COUNT(*)::int AS count,
               COUNT("dataFechamento")::int AS populated
        FROM "comandas"
      `);
      expect(Number(after[0].count)).toBe(Number(before[0].count));
      expect(Number(after[0].populated)).toBe(0);
    } finally {
      try {
        if (runner.isTransactionActive) {
          await runner.rollbackTransaction();
        }
      } finally {
        if (connected) {
          await runner.release();
        }
      }
    }
  });
});
