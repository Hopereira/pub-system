const path = require('node:path');
const fs = require('node:fs');
const configuredBackend = process.env.OP41_CANDIDATE_BACKEND_ROOT;
if (!configuredBackend || !path.isAbsolute(configuredBackend)) throw new Error('OP41_CANDIDATE_BACKEND_ROOT_REQUIRED');
const candidateBackend = path.resolve(configuredBackend);
if (!fs.existsSync(path.join(candidateBackend, 'package.json')) || !fs.existsSync(path.join(candidateBackend, 'src', 'database', 'data-source.ts'))) {
  throw new Error('OP41_CANDIDATE_BACKEND_ROOT_INVALID');
}
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_USER = 'postgres';
process.env.DB_PASSWORD = require('node:crypto').randomBytes(32).toString('hex');
process.env.DB_DATABASE = 'synthetic_offline';
process.env.DB_SSL = 'false';
process.env.NODE_ENV = 'test';
process.env.TENANT_RECOVERY_APP_ROLE = 'pubsys_app';
process.env.TS_NODE_PROJECT = path.join(candidateBackend, 'tsconfig.json');
require(path.join(candidateBackend, 'node_modules', 'ts-node')).register({
  transpileOnly: true,
  project: process.env.TS_NODE_PROJECT,
  compilerOptions: { module: 'commonjs', moduleResolution: 'node' },
});
const dataSource = require(path.join(candidateBackend, 'src', 'database', 'data-source.ts')).default;
(async () => {
  await dataSource.buildMetadatas();
  const migrations = dataSource.migrations;
  const undefinedIndexes = [];
  const names = migrations.map((migration, index) => {
    if (!migration) undefinedIndexes.push(index);
    return migration?.name || migration?.constructor?.name || null;
  });
  const duplicateNames = names.filter((name, index) => name && names.indexOf(name) !== index);
  console.log(JSON.stringify({ loaded: migrations.length, undefinedIndexes, nullNames: names.filter((name) => !name).length, duplicateNames, names }));
})().catch((error) => {
  console.error(`migration_inspection_failed=${error?.constructor?.name || 'Error'};message=${String(error?.message || error)}`);
  console.error(String(error?.stack || '').split(/\r?\n/).slice(0, 8).join('\n'));
  process.exitCode = 1;
});
