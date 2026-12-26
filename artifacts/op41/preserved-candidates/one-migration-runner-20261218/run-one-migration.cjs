const path = require('node:path');
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'commonjs' } });
const { DataSource } = require('typeorm');

const port = Number(process.argv[2]);
const database = process.argv[3];
const operation = process.argv[4] || 'up';
if (!Number.isInteger(port) || !database || !['up', 'down'].includes(operation)) {
  throw new Error('Usage: node run-one-migration.cjs <port> <database> [up|down]');
}

process.env.TENANT_RECOVERY_APP_ROLE = 'pubsys_app';
const migrationPath = path.resolve(process.argv[5]);
const { EnablePaymentTransactionRowLevelSecurity1795180000000 } = require(migrationPath);
const dataSource = new DataSource({
  type: 'postgres',
  host: '127.0.0.1',
  port,
  username: 'postgres',
  password: '',
  database,
  synchronize: false,
  logging: false,
  migrationsTableName: 'migrations',
  migrations: [EnablePaymentTransactionRowLevelSecurity1795180000000],
});

(async () => {
  await dataSource.initialize();
  try {
    if (operation === 'up') {
      const applied = await dataSource.runMigrations({ transaction: 'all' });
      const found = applied.some((migration) => migration.name === 'EnablePaymentTransactionRowLevelSecurity1795180000000');
      console.log(`migration_up=${found ? 'APPLIED' : 'ALREADY_APPLIED'}; count=${applied.length}`);
    } else {
      try {
        await dataSource.undoLastMigration({ transaction: 'all' });
        console.log('migration_down=UNEXPECTED_SUCCESS');
        process.exitCode = 2;
      } catch (error) {
        const expected = String(error && error.message || error).includes('forward-only');
        console.log(`migration_down=${expected ? 'REFUSED_AS_DESIGNED' : 'FAILED_UNEXPECTEDLY'}`);
        if (!expected) process.exitCode = 3;
      }
    }
  } finally {
    await dataSource.destroy();
  }
})().catch((error) => {
  console.error(`migration_operation_failed=${error && error.constructor ? error.constructor.name : 'Error'}`);
  process.exitCode = 1;
});
