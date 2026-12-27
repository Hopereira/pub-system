import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startIsolatedRedisRelay } from './r6-container-redis-relay.mjs';
import { encodeRespCommand, parseRespReply } from './r6-redis-relay.mjs';

const BACKEND = '/workspace/backend';
const RELAY_PORT = 16379;
const API_PORT = 39001;
const EVIDENCE_DIR = '/tmp/op41-auth-evidence';
const GUARD_PATH = '/opt/op41/r6-container-egress-guard.cjs';
const requireBackend = createRequire(path.join(BACKEND, 'package.json'));

function fail(message) {
  throw new Error(`OP41 isolated runner refused: ${message}`);
}

function ipv4IsPrivate(host) {
  const parts = String(host).split('.');
  if (parts.length !== 4 || parts.some((part) => !/^(0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255)) {
    return false;
  }
  const [a, b] = parts.map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function exactKeys(value, keys, description) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${description} is not an object`);
  const actual = Object.keys(value).sort();
  assert.deepEqual(actual, [...keys].sort(), `${description} has unexpected fields`);
}

async function readInput() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 256 * 1024) fail('stdin configuration exceeds the fixed size limit');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    fail('stdin configuration is not valid JSON');
  }
}

function hash(text) {
  return createHash('sha256').update(text).digest('hex');
}

function outputSummary(stage, status, stdout, stderr, secrets = []) {
  let safeOutput = `${stdout || ''}\n${stderr || ''}`;
  for (const secret of secrets.filter((value) => typeof value === 'string' && value.length > 0)) {
    safeOutput = safeOutput.split(secret).join('[REDACTED]');
  }
  safeOutput = safeOutput.replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[JWT]');
  const summaryLines = safeOutput.split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^(Test Suites:|Tests:|Snapshots:|Time:)/.test(line));
  process.stdout.write(JSON.stringify({
    stage,
    exitCode: status,
    sanitizedOutputSha256: hash(safeOutput),
    summaryLines,
  }) + '\n');
}

function spawnCaptured(command, args, env, stage, secrets = [], timeoutMs = 10 * 60_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: BACKEND,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    const timeout = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(new Error(`${stage} process could not start (${error.code || 'unknown'})`));
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      outputSummary(stage, code, stdout, stderr, secrets);
      resolve({ code, stdout, stderr });
    });
  });
}

function minimalChildEnvironment({ dbHost, dbPort, database, dbUser, dbPassword, redisHost, redisPort, fixtures, internalRole }) {
  const inheritedTargets = JSON.parse(process.env.OP41_R6_INTERNAL_TARGETS || 'null');
  if (
    process.env.OP41_R6_INTERNAL_NETWORK !== '1' ||
    process.env.NODE_OPTIONS !== `--require=${GUARD_PATH}` ||
    !globalThis[Symbol.for('op41.auth.r6.egress.guard.installed')] ||
    !Array.isArray(inheritedTargets)
  ) fail('network guard was not preloaded before the runner');

  const redisTarget = inheritedTargets.find((target) => target?.host === redisHost && target?.port === 6379);
  const pgTarget = inheritedTargets.find((target) => target?.host === dbHost && target?.port === 5432);
  if (!redisTarget || !pgTarget || !ipv4IsPrivate(dbHost) || !ipv4IsPrivate(redisHost)) {
    fail('PG/Redis IPs are not both exact private targets in the preloaded guard');
  }

  return {
    PATH: process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    NODE_ENV: 'test',
    NODE_OPTIONS: `--require=${GUARD_PATH}`,
    OP41_R6_INTERNAL_NETWORK: '1',
    OP41_R6_INTERNAL_ROLE: internalRole,
    OP41_R6_INTERNAL_TARGETS: JSON.stringify([pgTarget, redisTarget]),
    OP41_R6_LOOPBACK_PORTS: `${RELAY_PORT},${API_PORT}`,
    DB_HOST: dbHost,
    DB_PORT: String(dbPort),
    DB_DATABASE: database,
    DB_USER: dbUser,
    DB_PASSWORD: dbPassword,
    DB_SSL: 'false',
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: String(redisPort),
    SOCKET_IO_REDIS_ENABLED: 'true',
    FRONTEND_URL: 'http://127.0.0.1:3001',
    EMAIL_ENABLED: 'false',
    SENTRY_ENABLED: 'false',
    ALERTING_ENABLED: 'false',
    ALERT_ENABLED: 'false',
    OP41_AUTH_SYNTHETIC_RUN: '1',
    OP41_AUTH_INTERNAL_NETWORK_RUN: '1',
    OP41_AUTH_PG_HOST: dbHost,
    OP41_AUTH_PG_PORT: String(dbPort),
    OP41_AUTH_DB_NAME: database,
    OP41_AUTH_PINNED_PG_HOST: dbHost,
    OP41_AUTH_PINNED_REDIS_HOST: redisHost,
    OP41_AUTH_REDIS_HOST: '127.0.0.1',
    OP41_AUTH_REDIS_PORT: String(redisPort),
    OP41_AUTH_API_PORT: String(API_PORT),
    OP41_AUTH_EVIDENCE_DIR: EVIDENCE_DIR,
    OP41_AUTH_RUNTIME_ROLE_PRECREATED: '1',
    OP41_AUTH_RUNTIME_USER: dbUser,
    OP41_AUTH_RUNTIME_PASSWORD: dbPassword,
    OP41_AUTH_FIXTURE_JSON: JSON.stringify(fixtures),
  };
}

async function probeRedisSize(host, port) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let buffer = Buffer.alloc(0);
    const timer = setTimeout(() => socket.destroy(new Error('Redis preflight timed out')), 3000);
    socket.once('connect', () => socket.write(encodeRespCommand(['DBSIZE'])));
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      try {
        const reply = parseRespReply(buffer);
        if (!reply) return;
        if (reply.error || !Number.isSafeInteger(reply.value)) throw new Error('Redis preflight returned an invalid reply');
        clearTimeout(timer);
        socket.end();
        resolve(reply.value);
      } catch (error) {
        clearTimeout(timer);
        socket.destroy();
        reject(error);
      }
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function migrateAndSeed() {
  const config = await readInput();
  exactKeys(config, ['database', 'pgHost', 'pgPort', 'migrationUser', 'migrationPassword', 'syntheticPassword'], 'migration input');
  if (!/^op41_auth_r6_[a-f0-9]+_test$/.test(config.database)) fail('database name is outside the unique test namespace');
  if (!/^op41_mig_[a-f0-9]+$/.test(config.migrationUser) || !ipv4IsPrivate(config.pgHost) || config.pgPort !== 5432) {
    fail('migration endpoint or role is not pinned');
  }
  if (typeof config.migrationPassword !== 'string' || config.migrationPassword.length < 32 ||
      typeof config.syntheticPassword !== 'string' || config.syntheticPassword.length < 24) {
    fail('migration/fixture credential is missing or too short');
  }
  if (/runtime|owner|admin/i.test(Object.keys(config).join(','))) fail('unexpected role credentials were supplied to migration mode');

  const migrationEnv = {
    PATH: process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    NODE_ENV: 'test',
    NODE_OPTIONS: `--require=${GUARD_PATH}`,
    OP41_R6_INTERNAL_NETWORK: '1',
    OP41_R6_INTERNAL_ROLE: 'migration',
    OP41_R6_INTERNAL_TARGETS: JSON.stringify([{ host: config.pgHost, port: 5432 }]),
    OP41_R6_LOOPBACK_PORTS: '',
    DB_HOST: config.pgHost,
    DB_PORT: String(config.pgPort),
    DB_DATABASE: config.database,
    DB_USER: config.migrationUser,
    DB_PASSWORD: config.migrationPassword,
    DB_BOOTSTRAP_CONFIRM: `${config.pgHost}:${config.pgPort}/${config.database}`,
    DB_SSL: 'false',
  };
  const migration = await spawnCaptured(process.execPath, [
    '-r', requireBackend.resolve('ts-node/register'),
    '-r', requireBackend.resolve('tsconfig-paths/register'),
    'src/run-migrations.ts',
  ], migrationEnv, 'migrations', [config.migrationPassword, config.syntheticPassword]);
  if (migration.code !== 0) fail('official migration runner failed; raw output was suppressed');

  const { Client } = requireBackend('pg');
  const bcrypt = requireBackend('bcrypt');
  const client = new Client({
    host: config.pgHost,
    port: config.pgPort,
    database: config.database,
    user: config.migrationUser,
    password: config.migrationPassword,
    connectionTimeoutMillis: 5000,
  });
  let fixtures;
  await client.connect();
  try {
    const identity = await client.query(
      'SELECT current_database() AS database, current_user AS name, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = current_user',
    );
    const role = identity.rows[0];
    if (
      role?.database !== config.database || role?.name !== config.migrationUser ||
      role?.rolsuper !== false || role?.rolcreatedb !== false || role?.rolcreaterole !== false || role?.rolbypassrls !== false
    ) fail('migration/fixture role identity is not restricted');

    const suffix = randomBytes(8).toString('hex');
    const passwordHash = await bcrypt.hash(config.syntheticPassword, 10);
    await client.query('BEGIN');
    const tenantA = String((await client.query(
      'INSERT INTO tenants (nome, slug, plano, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [`Synthetic Auth A ${suffix}`, `op41-auth-a-${suffix}`, 'PRO', 'ATIVO'],
    )).rows[0].id);
    const tenantB = String((await client.query(
      'INSERT INTO tenants (nome, slug, plano, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [`Synthetic Auth B ${suffix}`, `op41-auth-b-${suffix}`, 'PRO', 'ATIVO'],
    )).rows[0].id);
    const emailA = `op41-auth-a-${suffix}@example.invalid`;
    const emailAPeer = `op41-auth-a-peer-${suffix}@example.invalid`;
    const emailB = `op41-auth-b-${suffix}@example.invalid`;
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    const employeeA = String((await client.query(
      'INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      ['Synthetic GARCOM A', emailA, passwordHash, 'GARCOM', 'ATIVO', tenantA],
    )).rows[0].id);
    const employeeAPeer = String((await client.query(
      'INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      ['Synthetic GARCOM A peer', emailAPeer, passwordHash, 'GARCOM', 'ATIVO', tenantA],
    )).rows[0].id);
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]);
    const employeeB = String((await client.query(
      'INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      ['Synthetic GARCOM B', emailB, passwordHash, 'GARCOM', 'ATIVO', tenantB],
    )).rows[0].id);
    await client.query('COMMIT');
    fixtures = {
      syntheticPassword: config.syntheticPassword,
      tenantA: { id: tenantA, employeeId: employeeA, email: emailA },
      tenantAOtherEmployee: { id: tenantA, employeeId: employeeAPeer, email: emailAPeer },
      tenantB: { id: tenantB, employeeId: employeeB, email: emailB },
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }

  process.stdout.write(`R6_FIXTURE_MANIFEST_B64:${Buffer.from(JSON.stringify(fixtures)).toString('base64')}\n`);
}

function validateFixtureManifest(fixtures) {
  if (!fixtures || typeof fixtures !== 'object') fail('fixture manifest is missing');
  const tenants = [fixtures.tenantA, fixtures.tenantAOtherEmployee, fixtures.tenantB];
  if (
    typeof fixtures.syntheticPassword !== 'string' || fixtures.syntheticPassword.length < 24 ||
    tenants.some((fixture) => !fixture || typeof fixture.id !== 'string' || !fixture.id ||
      typeof fixture.employeeId !== 'string' || !fixture.employeeId ||
      typeof fixture.email !== 'string' || !/^op41-auth-[a-z0-9-]+@example\.invalid$/i.test(fixture.email)) ||
    fixtures.tenantA.id !== fixtures.tenantAOtherEmployee.id ||
    fixtures.tenantA.id === fixtures.tenantB.id ||
    new Set(tenants.map((fixture) => fixture.employeeId)).size !== tenants.length
  ) fail('fixture manifest does not describe isolated synthetic employees/tenants');
}

async function verifyRuntimeDatabaseIdentity(config) {
  const { Client } = requireBackend('pg');
  const base = {
    host: config.pgHost,
    port: config.pgPort,
    database: config.database,
    connectionTimeoutMillis: 5000,
    statement_timeout: 5000,
  };
  const runtime = new Client({ ...base, user: config.runtimeUser, password: config.runtimePassword });
  let runtimeIdentity;
  try {
    await runtime.connect();
    const result = await runtime.query(
      'SELECT current_user AS role_name, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolinherit FROM pg_roles WHERE rolname = current_user',
    );
    runtimeIdentity = result.rows[0];
  } catch {
    fail('runtime PostgreSQL identity check could not authenticate/query');
  } finally {
    await runtime.end().catch(() => {});
  }
  if (
    !runtimeIdentity || runtimeIdentity.role_name !== config.runtimeUser || runtimeIdentity.rolcanlogin !== true ||
    runtimeIdentity.rolsuper !== false || runtimeIdentity.rolcreatedb !== false ||
    runtimeIdentity.rolcreaterole !== false || runtimeIdentity.rolbypassrls !== false || runtimeIdentity.rolinherit !== false
  ) fail('runtime PostgreSQL role is not the expected restricted identity');

  const adminProbe = new Client({ ...base, user: 'postgres', password: config.runtimePassword });
  let authError = null;
  try {
    await adminProbe.connect();
  } catch (error) {
    authError = error;
  } finally {
    await adminProbe.end().catch(() => {});
  }
  if (authError?.code !== '28P01') fail('runtime credential did not fail PostgreSQL administrator password authentication');
  process.stdout.write('R6_RUNTIME_ROLE_PREFLIGHT:PASS\n');
}

async function runJest() {
  const config = await readInput();
  exactKeys(config, [
    'database', 'pgHost', 'pgPort', 'runtimeUser', 'runtimePassword',
    'redisHost', 'redisPort', 'fixtures',
  ], 'Jest input');
  if (/migration|owner|admin/i.test(Object.keys(config).join(','))) fail('migration/owner/admin fields reached the Jest container');
  if (!/^op41_auth_r6_[a-f0-9]+_test$/.test(config.database) || !/^op41_rt_[a-f0-9]+$/.test(config.runtimeUser)) {
    fail('Jest database or runtime role name is not synthetic');
  }
  if (
    !ipv4IsPrivate(config.pgHost) || !ipv4IsPrivate(config.redisHost) ||
    config.pgPort !== 5432 || config.redisPort !== 6379 ||
    typeof config.runtimePassword !== 'string' || config.runtimePassword.length < 32
  ) fail('Jest runtime endpoint/credential is invalid');
  validateFixtureManifest(config.fixtures);
  await verifyRuntimeDatabaseIdentity(config);

  const relay = await startIsolatedRedisRelay({ upstreamHost: config.redisHost, upstreamPort: config.redisPort, listenPort: RELAY_PORT });
  try {
    const redisSize = await probeRedisSize(relay.host, relay.port);
    if (redisSize !== 0) fail('dedicated Redis default DB was not empty before AppModule');

    const env = minimalChildEnvironment({
      dbHost: config.pgHost,
      dbPort: config.pgPort,
      database: config.database,
      dbUser: config.runtimeUser,
      dbPassword: config.runtimePassword,
      redisHost: config.redisHost,
      redisPort: relay.port,
      fixtures: config.fixtures,
      internalRole: 'jest',
    });
    const jestEntry = requireBackend.resolve('jest/bin/jest');
    const result = await spawnCaptured(process.execPath, [
      '-r', requireBackend.resolve('ts-node/register'),
      '-r', requireBackend.resolve('tsconfig-paths/register'),
      jestEntry,
      '--config', './test/jest-e2e.json', '--runInBand', '--runTestsByPath',
      './test/auth-socket-session.synthetic.e2e-spec.ts',
    ], env, 'auth-r6-jest', [config.runtimePassword, config.fixtures.syntheticPassword]);
    if (result.code !== 0) fail('focused Auth AppModule/Jest run failed; sanitized summary was emitted');
  } finally {
    await relay.close();
  }
}

async function main() {
  if (process.execArgv.length !== 0) fail('runner forbids Node CLI preloads; use the image NODE_OPTIONS guard only');
  const mode = process.argv[2];
  if (mode === 'migrate-seed') return migrateAndSeed();
  if (mode === 'jest') return runJest();
  fail('select exactly one container role: migrate-seed or jest');
}

main().catch((error) => {
  const message = String(error?.message || 'isolated runner failed')
    .replace(/\b(?:op41_auth_r6_[a-f0-9]+_test|op41_mig_[a-f0-9]+|op41_rt_[a-f0-9]+)\b/gi, '[SYNTHETIC-ID]');
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});

