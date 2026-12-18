const path = require('node:path');

const fs = require('node:fs');
const configuredBackend = process.env.OP41_CANDIDATE_BACKEND_ROOT;
if (!configuredBackend || !path.isAbsolute(configuredBackend)) throw new Error('OP41_CANDIDATE_BACKEND_ROOT_REQUIRED');
const candidateBackend = path.resolve(configuredBackend);
if (!fs.existsSync(path.join(candidateBackend, 'package.json')) || !fs.existsSync(path.join(candidateBackend, 'src', 'database', 'data-source.ts'))) {
  throw new Error('OP41_CANDIDATE_BACKEND_ROOT_INVALID');
}
const [portText, database, phase = 'all'] = process.argv.slice(2);
const port = Number(portText);
if (!Number.isInteger(port) || port < 1 || port > 65535 || !database || !['pre-final', 'all'].includes(phase)) {
  throw new Error('Usage: node run-full-app-migrations.cjs <port> <database> <pre-final|all>');
}

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = String(port);
process.env.DB_USER = 'postgres';
process.env.DB_PASSWORD = process.env.OP41_MIGRATION_DB_PASSWORD;
if (!process.env.DB_PASSWORD) throw new Error('OP41_MIGRATION_DB_PASSWORD_REQUIRED');
process.env.DB_DATABASE = database;
process.env.DB_SSL = 'false';
process.env.NODE_ENV = 'test';
process.env.TENANT_RECOVERY_APP_ROLE = 'pubsys_app';
process.env.DB_BOOTSTRAP_CONFIRM = `127.0.0.1:${port}/${database}`;
process.env.NODE_PATH = path.join(candidateBackend, 'node_modules');
process.env.TS_NODE_PROJECT = path.join(candidateBackend, 'tsconfig.json');
require(path.join(candidateBackend, 'node_modules', 'ts-node')).register({
  transpileOnly: true,
  project: process.env.TS_NODE_PROJECT,
  compilerOptions: { module: 'commonjs', moduleResolution: 'node' },
});

const dataSourceModule = require(path.join(candidateBackend, 'src', 'database', 'data-source.ts'));
const { runMigrationsSafely } = require(path.join(candidateBackend, 'src', 'database', 'bootstrap.ts'));
const dataSource = dataSourceModule.default;
const finalMigration = 'EnablePaymentTransactionRowLevelSecurity1795180000000';

(async () => {
  await dataSource.initialize();
  const allMigrations = dataSource.migrations;
  if (allMigrations.length !== 60) throw new Error(`Expected 60 canonical migrations; loaded ${allMigrations.length}.`);
  const names = allMigrations.map((migration) => migration.name || migration.constructor.name);
  if (!names.includes(finalMigration) || names.filter((name) => name === finalMigration).length !== 1) {
    throw new Error('The final candidate migration is missing or duplicated in the canonical migration set.');
  }
  if (phase === 'pre-final') {
    dataSource.migrations = allMigrations.filter((migration) => (migration.name || migration.constructor.name) !== finalMigration);
  }
  const expectedCount = phase === 'pre-final' ? 59 : 60;
  if (dataSource.migrations.length !== expectedCount) throw new Error('Migration phase selection was not exact.');
  const applied = await runMigrationsSafely(dataSource);
  const history = await dataSource.query('SELECT count(*)::integer AS count FROM public.migrations');
  const marker = await dataSource.query(
    `SELECT count(*)::integer AS count FROM public.pubsystem_schema_baseline WHERE version = 'pubsystem-entity-snapshot-08e204-v1'`,
  );
  if (Number(history[0]?.count) !== expectedCount) {
    throw new Error(`Expected ${expectedCount} applied migration rows; found ${history[0]?.count}.`);
  }
  if (Number(marker[0]?.count) !== 1) throw new Error('Canonical schema baseline marker is missing.');
  console.log(JSON.stringify({ phase, loaded: allMigrations.length, appliedThisRun: applied.length, appliedHistory: Number(history[0].count), baselineMarker: Number(marker[0].count) }));
})().catch((error) => {
  const message = String(error?.message || error).replace(/(password|secret|token|bearer)\s*[:=]\s*\S+/gi, '$1=[redacted]');
  console.error(`full_app_migration_failed=${error?.constructor?.name || 'Error'};message=${message}`);
  process.exitCode = 1;
}).finally(async () => {
  if (dataSource.isInitialized) await dataSource.destroy();
});
