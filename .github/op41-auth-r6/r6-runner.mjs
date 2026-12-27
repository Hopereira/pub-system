import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeRespCommand, parseRespReply, startRedisDb15Relay } from './r6-redis-relay.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = 'C:\\tmp\\op41-auth-logout-race-2c0f\\backend';
const EXPECTED_HEAD = 'f3b9266e33e541671ae0b7a325343e93ec9dc65c';
const EXPECTED_LOCK_SHA256 = '84C7C3E4D0B516639F85E5F7629CBF3A1012FA9D7D051B1C76B5F1AD4E5ECD8E';
const EXPECTED_BASELINE_SHA256 = 'DC0CBB1690EE7922BD3023857B31D7F320481768465FAA3F957F129560FA1288';
const RUN_ID = 'f07ff347c3';
const DOCKER_CONTEXT = 'desktop-linux';
const DOCKER_CONTEXT_HOST = 'npipe:////./pipe/dockerDesktopLinuxEngine';
const PG = Object.freeze({
  name: 'op41-bill-checkout-d6a6d23a-pg',
  id: '320c0305319754d482c3aebb397748e0cc965f32b88303465d45c23c9d5c1fc8',
  imageId: 'sha256:2a0d0fe14825b0939f78a8cad5cd4e6aa68bf94d0e5dd96e24b6d23af4315545',
  network: 'op41-bill-checkout-d6a6d23a-net',
  networkId: '8aed7fe85a6ba3d961117000c373f029e9c5561c39892faed9df15871cce87ac',
  port: 55491,
});
const REDIS = Object.freeze({
  name: `op41-auth-r6-${RUN_ID}-redis`,
  image: 'redis:7.4.9-alpine',
  imageId: 'sha256:6ab0b6e7381779332f97b8ca76193e45b0756f38d4c0dcda72dbb3c32061ab99',
  network: `op41-auth-r6-${RUN_ID}-net`,
  database: 15,
});
const DB_NAME = `op41_auth_r6_${RUN_ID}_test`;
const MIGRATION_ROLE = `op41_mig_${RUN_ID}`;
const RUNTIME_ROLE = `op41_rt_${RUN_ID}`;
const EVIDENCE_DIR = path.join(HERE, `evidence-r6-${RUN_ID}`);
const EGRESS_GUARD = path.join(HERE, 'r6-egress-guard.cjs');
const CALLER_SCRIPT = path.join(HERE, 'r6-caller.ps1');

function fail(message) {
  throw new Error(`OP41 Auth r6 runner refused: ${message}`);
}

function runDocker(args, label, input) {
  try {
    const options = { encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024, env: minimalOsEnvironment() };
    if (input !== undefined) options.input = input;
    return execFileSync('docker', ['--context', DOCKER_CONTEXT, ...args], options).trim();
  } catch {
    fail(`Docker ${label} failed; command output is intentionally not forwarded`);
  }
}

function dockerFormat(kind, name, template) {
  const command = kind === 'network' ? ['network', 'inspect'] : ['inspect'];
  return runDocker([...command, '--format', template, name], `${kind} metadata query`);
}

function assertPublishedPort(ports, key, hostPort, allowDynamic = false) {
  const publishedKeys = Object.keys(ports ?? {}).filter((port) => ports[port] !== null);
  assert.deepEqual(publishedKeys, [key]);
  const bindings = ports[key];
  assert.ok(Array.isArray(bindings) && bindings.length === 1);
  assert.equal(bindings[0].HostIp, '127.0.0.1');
  const actualPort = Number(bindings[0].HostPort);
  assert.ok(Number.isInteger(actualPort) && actualPort >= 1 && actualPort <= 65535);
  if (!allowDynamic) assert.equal(actualPort, hostPort);
  return actualPort;
}

function validatePgProjection(projection) {
  assert.equal(projection.id, PG.id);
  assert.equal(projection.imageId, PG.imageId);
  assert.equal(projection.state, 'running');
  assert.equal(projection.networkMode, PG.network);
  assert.equal(projection.networkId, PG.networkId);
  assert.equal(projection.networkInternal, true);
  assert.deepEqual(projection.networkNames, [PG.network]);
  assertPublishedPort(projection.configuredPorts, '5432/tcp', PG.port);
  const runtimeBindings = projection.ports?.['5432/tcp'];
  if (!Array.isArray(runtimeBindings) || runtimeBindings.length !== 1) {
    fail('PostgreSQL host binding is configured but is not active in NetworkSettings.Ports');
  }
  assertPublishedPort(projection.ports, '5432/tcp', PG.port);
  return { host: '127.0.0.1', port: PG.port, containerId: PG.id };
}

function validateRedisProjection(projection, expectedContainerId, expectedNetworkId, expectedHostPort) {
  assert.equal(projection.id, expectedContainerId);
  assert.match(projection.id, /^[0-9a-f]{64}$/);
  assert.equal(projection.imageId, REDIS.imageId);
  assert.equal(projection.state, 'running');
  assert.equal(projection.networkMode, REDIS.network);
  assert.equal(projection.networkId, expectedNetworkId);
  assert.equal(projection.networkInternal, true);
  assert.deepEqual(projection.networkNames, [REDIS.network]);
  assert.deepEqual(projection.networkContainerIds, [projection.id]);
  assert.deepEqual(projection.mounts, [{ type: 'tmpfs', destination: '/data' }]);
  const port = assertPublishedPort(projection.ports, '6379/tcp', undefined, true);
  assert.equal(port, expectedHostPort);
  return { host: '127.0.0.1', port, containerId: projection.id, networkId: projection.networkId };
}

function redisRunArgs(hostPort) {
  return [
    'run', '--detach', '--pull=never', '--name', REDIS.name,
    '--network', REDIS.network,
    '--publish', `127.0.0.1:${hostPort}:6379/tcp`,
    '--cpus=0.5', '--memory=128m',
    '--tmpfs', '/data:rw,noexec,nosuid,size=32m',
    REDIS.imageId, 'redis-server', '--save', '', '--appendonly', 'no',
  ];
}

function minimalChildEnvironment(allowedPorts) {
  const child = {};
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE']) {
    if (process.env[key]) child[key] = process.env[key];
  }
  const ports = [...new Set(allowedPorts.map(Number))].sort((a, b) => a - b);
  if (ports.some((port) => !Number.isInteger(port) || port < 1 || port > 65535)) fail('invalid local port allowlist');
  child.OP41_R6_LOOPBACK_PORTS = ports.join(',');
  child.NODE_OPTIONS = `--require=${EGRESS_GUARD.replaceAll('\\', '/')}`;
  child.NODE_ENV = 'test';
  child.EMAIL_ENABLED = 'false';
  child.SENTRY_ENABLED = 'false';
  child.ALERTING_ENABLED = 'false';
  child.ALERT_ENABLED = 'false';
  child.LOG_LEVEL = 'warn';
  child.DB_SSL = 'false';
  child.SOCKET_IO_REDIS_ENABLED = 'true';
  child.FRONTEND_URL = 'http://127.0.0.1:3001';
  return child;
}

function buildJestEnvironment(allowedPorts, relayPort, apiPort, runtimePassword, fixtures) {
  const env = minimalChildEnvironment(allowedPorts);
  Object.assign(env, {
    DB_HOST: '127.0.0.1', DB_PORT: String(PG.port), DB_DATABASE: DB_NAME,
    DB_USER: RUNTIME_ROLE, DB_PASSWORD: runtimePassword,
    OP41_AUTH_SYNTHETIC_RUN: '1', OP41_AUTH_PG_HOST: '127.0.0.1',
    OP41_AUTH_PG_PORT: String(PG.port), OP41_AUTH_DB_NAME: DB_NAME,
    OP41_AUTH_RUNTIME_ROLE_PRECREATED: '1',
    OP41_AUTH_RUNTIME_USER: RUNTIME_ROLE, OP41_AUTH_RUNTIME_PASSWORD: runtimePassword,
    OP41_AUTH_REDIS_HOST: '127.0.0.1', OP41_AUTH_REDIS_PORT: String(relayPort),
    OP41_AUTH_API_PORT: String(apiPort), OP41_AUTH_EVIDENCE_DIR: EVIDENCE_DIR,
    OP41_AUTH_FIXTURE_JSON: JSON.stringify(fixtures),
  });
  for (const key of Object.keys(env)) {
    if (/^(ALERT|SMTP|EMAIL|SENTRY|WEBHOOK|MERCADOPAGO|MP_|PICPAY|PAGSEGURO|PAYMENT|GCS|CLOUD)/i.test(key)) delete env[key];
  }
  Object.assign(env, {
    EMAIL_ENABLED: 'false', SENTRY_ENABLED: 'false', ALERTING_ENABLED: 'false', ALERT_ENABLED: 'false',
    NODE_OPTIONS: `--require=${EGRESS_GUARD.replaceAll('\\', '/')}`,
  });
  return env;
}

function minimalOsEnvironment() {
  const child = {};
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE']) {
    if (process.env[key]) child[key] = process.env[key];
  }
  return child;
}

function psqlAdmin(sql, label) {
  return runDocker([
    'exec', '-i', '--user', 'postgres', PG.id,
    'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|',
  ], label, sql);
}

function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function sqlIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

async function seedAuthFixtures(ownerClient, requireBackend) {
  const suffix = randomBytes(8).toString('hex');
  const syntheticPassword = randomBytes(24).toString('base64url');
  const passwordHash = await requireBackend('bcrypt').hash(syntheticPassword, 10);
  const tenantAId = String((await ownerClient.query(
    'INSERT INTO tenants (nome, slug, plano, status) VALUES ($1, $2, $3, $4) RETURNING id',
    ['Synthetic Auth A ' + suffix, 'op41-auth-a-' + suffix, 'PRO', 'ATIVO'],
  )).rows[0].id);
  const tenantBId = String((await ownerClient.query(
    'INSERT INTO tenants (nome, slug, plano, status) VALUES ($1, $2, $3, $4) RETURNING id',
    ['Synthetic Auth B ' + suffix, 'op41-auth-b-' + suffix, 'PRO', 'ATIVO'],
  )).rows[0].id);
  const emailA = `op41-auth-a-${suffix}@example.invalid`;
  const emailAOtherEmployee = `op41-auth-a-peer-${suffix}@example.invalid`;
  const emailB = `op41-auth-b-${suffix}@example.invalid`;
  const employeeAId = String((await ownerClient.query(
    'INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    ['Synthetic GARCOM A', emailA, passwordHash, 'GARCOM', 'ATIVO', tenantAId],
  )).rows[0].id);
  const employeeAOtherId = String((await ownerClient.query(
    'INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    ['Synthetic GARCOM A peer', emailAOtherEmployee, passwordHash, 'GARCOM', 'ATIVO', tenantAId],
  )).rows[0].id);
  const employeeBId = String((await ownerClient.query(
    'INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    ['Synthetic GARCOM B', emailB, passwordHash, 'GARCOM', 'ATIVO', tenantBId],
  )).rows[0].id);
  return {
    syntheticPassword,
    tenantA: { id: tenantAId, employeeId: employeeAId, email: emailA },
    tenantAOtherEmployee: { id: tenantAId, employeeId: employeeAOtherId, email: emailAOtherEmployee },
    tenantB: { id: tenantBId, employeeId: employeeBId, email: emailB },
  };
}

function validatePgPeerPreflight() {
  const identity = psqlAdmin(
    "SELECT current_database() || '|' || current_user || '|' || rolsuper || '|' || rolcreatedb || '|' || rolcreaterole FROM pg_roles WHERE rolname = current_user;",
    'local PostgreSQL peer identity check',
  ).split('|');
  if (identity.length !== 5 || identity[0] !== 'postgres' || identity[1] !== 'postgres' || identity[2] !== 'true' || identity[3] !== 'true' || identity[4] !== 'true') {
    fail('pinned PostgreSQL container does not provide the expected local peer identity');
  }
}

function collectDockerPreflight() {
  const contextHost = runDocker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}', DOCKER_CONTEXT], 'local context pin');
  assert.equal(contextHost, DOCKER_CONTEXT_HOST);
  runDocker(['version', '--format', '{{.Server.Version}}'], 'daemon preflight');
  validatePgPeerPreflight();

  const pgProjection = {
    id: dockerFormat('container', PG.name, '{{.Id}}'),
    imageId: dockerFormat('container', PG.name, '{{.Image}}'),
    state: dockerFormat('container', PG.name, '{{.State.Status}}'),
    networkMode: dockerFormat('container', PG.name, '{{.HostConfig.NetworkMode}}'),
    ports: JSON.parse(dockerFormat('container', PG.name, '{{json .NetworkSettings.Ports}}')),
    configuredPorts: JSON.parse(dockerFormat('container', PG.name, '{{json .HostConfig.PortBindings}}')),
    networkNames: dockerFormat('container', PG.name, '{{range $name, $network := .NetworkSettings.Networks}}{{$name}};{{end}}').split(';').filter(Boolean).sort(),
    networkId: dockerFormat('container', PG.name, `{{range $name, $network := .NetworkSettings.Networks}}{{$network.NetworkID}}{{end}}`),
  };
  const pgNetwork = {
    id: dockerFormat('network', PG.network, '{{.Id}}'),
    internal: dockerFormat('network', PG.network, '{{.Internal}}') === 'true',
  };
  pgProjection.networkId = pgNetwork.id;
  pgProjection.networkInternal = pgNetwork.internal;
  const pg = validatePgProjection(pgProjection);

  const image = runDocker(['image', 'inspect', '--format', '{{.Id}}|{{json .Config.Volumes}}', REDIS.image], 'local Redis image preflight');
  const [imageId, imageVolumes] = image.split('|', 2);
  assert.equal(imageId, REDIS.imageId);
  assert.deepEqual(JSON.parse(imageVolumes), { '/data': {} });

  const existingContainers = runDocker(['ps', '-aq', '--filter', `name=^/${REDIS.name}$`], 'Redis name collision preflight');
  const existingNetworks = runDocker(['network', 'ls', '-q', '--filter', `name=^${REDIS.network}$`], 'network name collision preflight');
  if (existingContainers || existingNetworks) fail('planned r6 Redis/network name already exists; preserving collision');

  let head;
  try {
    head = execFileSync('git', ['-C', BACKEND, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true, env: minimalOsEnvironment() }).trim();
    const status = execFileSync('git', ['-C', BACKEND, 'status', '--porcelain'], { encoding: 'utf8', windowsHide: true, env: minimalOsEnvironment() }).trim();
    if (status) fail('Auth worktree is dirty; preserving local state');
  } catch {
    fail('candidate Git state could not be verified');
  }
  assert.equal(head, EXPECTED_HEAD);
  const lockHash = createHash('sha256').update(readFileSync(path.join(BACKEND, 'package-lock.json'))).digest('hex').toUpperCase();
  assert.equal(lockHash, EXPECTED_LOCK_SHA256);
  if (!existsSync(path.join(BACKEND, 'node_modules'))) fail('verified backend dependencies are absent');
  if (existsSync(path.join(BACKEND, '.env'))) fail('backend .env exists; refusing to inspect or inherit it');
  const baselinePath = path.join(BACKEND, 'src', 'database', 'bootstrap', 'v1-entity-snapshot-08e204.sql');
  const baselineHash = createHash('sha256').update(readFileSync(baselinePath, 'utf8').replace(/\r\n/g, '\n')).digest('hex').toUpperCase();
  assert.equal(baselineHash, EXPECTED_BASELINE_SHA256);
  return { pg, redisImageId: imageId, head, lockHash, baselineHash };
}

function inspectRedisWithCaller(containerId, networkId, hostPort) {
  const powershell = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell.exe';
  const result = spawnSync(powershell, [
    '-NoProfile', '-File', CALLER_SCRIPT,
    '-RedisContainerId', containerId, '-RedisNetworkId', networkId,
    '-RedisHostPort', String(hostPort), '-AsJson',
  ], { encoding: 'utf8', env: minimalOsEnvironment() });
  if (result.status !== 0) fail('pinned Docker caller rejected the Redis endpoint');
  const parsed = JSON.parse(result.stdout.trim());
  assert.equal(parsed.PgHost, '127.0.0.1');
  assert.equal(parsed.PgPort, PG.port);
  assert.equal(parsed.RedisUpstreamHost, '127.0.0.1');
  return parsed;
}

function reserveLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

async function assertLoopbackPortAvailable(port) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => server.close((error) => error ? reject(error) : resolve()));
  });
}

function probeRedisDbSize(host, port) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let buffer = Buffer.alloc(0);
    const timer = setTimeout(() => socket.destroy(new Error('Redis DB15 probe timed out')), 3000);
    socket.once('connect', () => socket.write(encodeRespCommand(['DBSIZE'])));
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      try {
        const reply = parseRespReply(buffer);
        if (!reply) return;
        clearTimeout(timer);
        socket.end();
        if (reply.error) reject(new Error('Dedicated Redis DB15 probe returned an error'));
        else resolve(Number(reply.value));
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

function sanitizedSummary(label, result, secrets = []) {
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  let sanitized = output;
  for (const secret of secrets.filter(Boolean)) sanitized = sanitized.split(secret).join('[REDACTED]');
  const lines = sanitized.split(/\r?\n/).filter((line) => /^(Test Suites:|Tests:|Snapshots:|Time:)/.test(line.trim()));
  return {
    label,
    exitCode: result.status ?? null,
    outputSha256: createHash('sha256').update(sanitized).digest('hex'),
    summaryLines: lines,
  };
}

function spawnNodeScript(scriptArgs, env, label, secrets) {
  const result = spawnSync(process.execPath, scriptArgs, {
    cwd: BACKEND,
    env,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) fail(`${label} process could not start`);
  const summary = sanitizedSummary(label, result, secrets);
  if (result.status !== 0) {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    writeFileSync(path.join(EVIDENCE_DIR, `${label}-failed-summary.json`), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
    fail(`${label} failed with exit ${result.status}; sanitized summary preserved`);
  }
  return summary;
}

async function createDbAndRun(targets, relay, apiPort) {
  const relayPort = relay.port;
  const allowedPorts = [PG.port, targets.RedisUpstreamPort, relayPort, apiPort];
  process.env.OP41_R6_LOOPBACK_PORTS = [...new Set(allowedPorts)].join(',');
  require(EGRESS_GUARD);

  const requireBackend = createRequire(path.join(BACKEND, 'package.json'));
  const { Client } = requireBackend('pg');
  const migrationPassword = randomBytes(36).toString('base64url');
  const runtimePassword = randomBytes(36).toString('base64url');
  const migrationChildEnv = minimalChildEnvironment(allowedPorts);
  Object.assign(migrationChildEnv, {
    DB_HOST: '127.0.0.1', DB_PORT: String(PG.port), DB_DATABASE: DB_NAME,
    DB_USER: MIGRATION_ROLE, DB_PASSWORD: migrationPassword,
    DB_BOOTSTRAP_CONFIRM: `127.0.0.1:${PG.port}/${DB_NAME}`,
  });
  const secrets = [migrationPassword, runtimePassword];
  const summaries = [];
  let fixtureData;
  const collision = psqlAdmin(
    `SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = ${sqlLiteral(DB_NAME)}) || '|' ||
            EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${sqlLiteral(MIGRATION_ROLE)}) || '|' ||
            EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${sqlLiteral(RUNTIME_ROLE)});`,
    'synthetic database/role collision check',
  );
  if (collision !== 'false|false|false') fail('unique r6 database/role name collision; preserving existing objects');
  const createSql = [
    `CREATE ROLE ${sqlIdentifier(MIGRATION_ROLE)} LOGIN PASSWORD ${sqlLiteral(migrationPassword)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;`,
    `CREATE ROLE ${sqlIdentifier(RUNTIME_ROLE)} LOGIN PASSWORD ${sqlLiteral(runtimePassword)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;`,
    `CREATE DATABASE ${sqlIdentifier(DB_NAME)} OWNER ${sqlIdentifier(MIGRATION_ROLE)};`,
  ].join('\n') + '\n';
  psqlAdmin(createSql, 'synthetic database and restricted role creation');
  const roleFlags = psqlAdmin(
    `SELECT rolname || '|' || rolsuper || '|' || rolbypassrls || '|' || rolcreatedb || '|' || rolcreaterole FROM pg_roles WHERE rolname IN (${sqlLiteral(MIGRATION_ROLE)}, ${sqlLiteral(RUNTIME_ROLE)}) ORDER BY rolname;`,
    'restricted role verification',
  ).split(/\r?\n/).filter(Boolean).map((line) => line.split('|'));
  if (
    roleFlags.length !== 2 ||
    roleFlags.some((role) => role.length !== 5 || role.slice(1).some((flag) => flag !== 'false')) ||
    roleFlags[0][0] !== MIGRATION_ROLE || roleFlags[1][0] !== RUNTIME_ROLE
  ) fail('synthetic migration/runtime role flags are not least privilege');

  const tsNode = requireBackend.resolve('ts-node/register');
    const tsconfigPaths = requireBackend.resolve('tsconfig-paths/register');
    summaries.push(spawnNodeScript(['-r', tsNode, '-r', tsconfigPaths, 'src/run-migrations.ts'], migrationChildEnv, 'migrations', secrets));

    const ownerClient = new Client({
      host: '127.0.0.1', port: PG.port, database: DB_NAME,
      user: MIGRATION_ROLE, password: migrationPassword, connectionTimeoutMillis: 5000,
    });
    await ownerClient.connect();
    try {
      const ownerIdentity = await ownerClient.query(
        'SELECT current_user AS name, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = current_user',
      );
      if (
        ownerIdentity.rows[0]?.name !== MIGRATION_ROLE || ownerIdentity.rows[0]?.rolsuper ||
        ownerIdentity.rows[0]?.rolcreatedb || ownerIdentity.rows[0]?.rolcreaterole || ownerIdentity.rows[0]?.rolbypassrls
      ) {
        fail('migration/fixture owner is not restricted');
      }
      const grants = [
        [`SELECT format('GRANT CONNECT ON DATABASE %I TO %I', $1, $2) AS statement`, [DB_NAME, RUNTIME_ROLE]],
        [`SELECT format('GRANT USAGE ON SCHEMA public TO %I', $1) AS statement`, [RUNTIME_ROLE]],
        [`SELECT format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', $1) AS statement`, [RUNTIME_ROLE]],
        [`SELECT format('GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO %I', $1) AS statement`, [RUNTIME_ROLE]],
      ];
      for (const [sql, values] of grants) {
        const result = await ownerClient.query(sql, values);
        await ownerClient.query(result.rows[0].statement);
      }
      // Current migrations ENABLE RLS but do not FORCE it; the restricted DB owner seeds only this new DB without BYPASSRLS.
      fixtureData = await seedAuthFixtures(ownerClient, requireBackend);
    } finally {
      await ownerClient.end();
    }
    if (!fixtureData) fail('synthetic fixture coordinator did not return fixture metadata');
    secrets.push(fixtureData.syntheticPassword);
    const jestEnv = buildJestEnvironment(allowedPorts, relayPort, apiPort, runtimePassword, fixtureData);
    const jestEntry = requireBackend.resolve('jest/bin/jest');
    summaries.push(spawnNodeScript([
      '-r', tsNode, '-r', tsconfigPaths, jestEntry,
      '--config', './test/jest-e2e.json', '--runInBand', '--runTestsByPath',
      './test/auth-socket-session.synthetic.e2e-spec.ts',
    ], jestEnv, 'auth-r6-jest', secrets));

    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const summary = {
      classification: 'synthetic AppModule + PostgreSQL + dedicated Redis DB15',
      sourceHead: EXPECTED_HEAD,
      database: DB_NAME,
      migrationRole: MIGRATION_ROLE,
      runtimeRole: RUNTIME_ROLE,
      pgContainerId: PG.id,
      redisContainerId: targets.RedisContainerId,
      redisNetworkId: targets.RedisNetworkId,
      pgEndpoint: `127.0.0.1:${PG.port}`,
      redisRelayEndpoint: `127.0.0.1:${relayPort}`,
      redisUpstreamEndpoint: `127.0.0.1:${targets.RedisUpstreamPort}`,
      allowedLoopbackPorts: [...new Set(allowedPorts)].sort((a, b) => a - b),
      externalIntegrationFlags: { email: false, sentry: false, alerting: false },
      egressGuardSha256: createHash('sha256').update(readFileSync(EGRESS_GUARD)).digest('hex'),
      summaries,
      completedAt: new Date().toISOString(),
    };
    writeFileSync(path.join(EVIDENCE_DIR, `auth-r6-summary-${RUN_ID}.json`), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
}

async function execute() {
  if (process.execArgv.length !== 0) {
    fail('execute must use the single NODE_OPTIONS guard preload with no CLI preloads');
  }
  fail('execution is disabled: this runner still targets the preserved Billing PostgreSQL; an isolated PG17 + Redis runtime must be reviewed first');

  if (!process.argv.includes('--gate7-reviewed')) fail('execution is gated until Gate7 reviews the runner; use --dry-run or --selftest meanwhile');
  const requestedPort = (option) => {
    const index = process.argv.indexOf(option);
    const value = index >= 0 ? Number(process.argv[index + 1]) : NaN;
    if (!Number.isInteger(value) || value < 1 || value > 65535) fail(`missing or invalid ${option}`);
    return value;
  };
  const redisHostPort = requestedPort('--redis-host-port');
  const relayPort = requestedPort('--relay-port');
  const apiPort = requestedPort('--api-port');
  const requestedPorts = [...new Set([PG.port, redisHostPort, relayPort, apiPort])].sort((a, b) => a - b);
  if (requestedPorts.length !== 4) fail('r6 loopback ports must be unique');
  const guardNodeOptions = `--require=${EGRESS_GUARD.replaceAll('\\', '/')}`;
  if (
    process.env.NODE_OPTIONS !== guardNodeOptions ||
    process.execArgv.length !== 0 ||
    !globalThis[Symbol.for('op41.auth.r6.egress.guard.installed')]
  ) {
    fail('execute must use the single NODE_OPTIONS guard preload with no CLI preloads');
  }
  const preloadedPorts = String(process.env.OP41_R6_LOOPBACK_PORTS || '').split(',').map(Number).sort((a, b) => a - b);
  assert.deepEqual(preloadedPorts, requestedPorts);
  await Promise.all([redisHostPort, relayPort, apiPort].map(assertLoopbackPortAvailable));

  const preflight = collectDockerPreflight();
  const networkId = runDocker(['network', 'create', '--internal', REDIS.network], 'internal network creation').split(/\r?\n/).at(-1).trim();
  if (!/^[0-9a-f]{64}$/.test(networkId)) fail('Docker did not return a full Redis network ID');
  const containerId = runDocker(redisRunArgs(redisHostPort), 'dedicated Redis creation').split(/\r?\n/).at(-1).trim();
  if (!/^[0-9a-f]{64}$/.test(containerId)) fail('docker did not return a full Redis container ID');
  const targets = inspectRedisWithCaller(containerId, networkId, redisHostPort);
  if (targets.RedisUpstreamPort !== redisHostPort) fail('pinned Redis caller returned a different upstream port');
  const redisDb15Size = await probeRedisDbSize(targets.RedisUpstreamHost, targets.RedisUpstreamPort);
  if (redisDb15Size !== 0) fail('dedicated Redis DB15 was not empty; preserving state');
  const relay = await startRedisDb15Relay({
    upstreamHost: targets.RedisUpstreamHost,
    upstreamPort: targets.RedisUpstreamPort,
    listenHost: '127.0.0.1',
    listenPort: relayPort,
    database: 15,
  });
  try {
    if (relay.port !== relayPort) fail('Redis relay did not bind the caller-selected loopback port');
    const relayProbeSize = await probeRedisDbSize(relay.host, relay.port);
    if (relayProbeSize !== 0) fail('forced DB15 relay did not select an empty database');
    await createDbAndRun(targets, relay, apiPort);
    process.stdout.write(`Preserved lab resources: ${REDIS.name} (${containerId}), network ${REDIS.network} (${networkId}); no cleanup requested.\n`);
  } finally {
    await relay.close();
  }
  void preflight;
}

function syntheticProjection() {
  return {
    pg: {
      id: PG.id, imageId: PG.imageId, state: 'running', networkMode: PG.network,
      networkId: PG.networkId, networkInternal: true, networkNames: [PG.network],
      ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: String(PG.port) }] },
      configuredPorts: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: String(PG.port) }] },
    },
    redis: {
      id: 'b9a5b53b8cc2824b589193d0f488a1d0f46986636a95b048a96e201615c70a70',
      imageId: REDIS.imageId, state: 'running', networkMode: REDIS.network,
      networkId: 'f07ff347c3f0f07ff347c3f0f07ff347c3f0f07ff347c3f0f07ff347c3f0f07',
      networkInternal: true, networkNames: [REDIS.network],
      networkContainerIds: ['b9a5b53b8cc2824b589193d0f488a1d0f46986636a95b048a96e201615c70a70'],
      ports: { '6379/tcp': [{ HostIp: '127.0.0.1', HostPort: '63791' }] },
      mounts: [{ type: 'tmpfs', destination: '/data' }],
    },
  };
}

async function testPreloadedChild(allowedPort) {
  const server = net.createServer((socket) => socket.end('ok'));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(allowedPort, '127.0.0.1', resolve);
  });
  const blockedPort = allowedPort === 65535 ? 65534 : allowedPort + 1;
  const childEnv = minimalChildEnvironment([allowedPort]);
  const expectedNodeOptions = `--require=${EGRESS_GUARD.replaceAll('\\', '/')}`;
  const childCode = `
    const net = require('node:net');
    const fail = (code) => process.exit(code);
    if (!globalThis[Symbol.for('op41.auth.r6.egress.guard.installed')]) fail(41);
    if (process.env.NODE_OPTIONS !== ${JSON.stringify(expectedNodeOptions)}) fail(42);
    const allowed = net.connect({ host: '127.0.0.1', port: ${allowedPort} });
    allowed.once('error', () => fail(43));
    allowed.once('end', () => {
      process.env.OP41_R6_LOOPBACK_PORTS += ',${blockedPort}';
      const denied = net.connect({ host: '127.0.0.1', port: ${blockedPort} });
      denied.once('error', (error) => fail(error.code === 'OP41_R6_EGRESS_BLOCKED' ? 0 : 44));
      denied.once('connect', () => fail(45));
    });
  `;
  try {
    const result = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['-e', childCode], {
        env: childEnv,
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'ignore'],
      });
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('preloaded child selftest timed out'));
      }, 5000);
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
    assert.equal(result, 0, 'child must preload guard, allow exact loopback, then block unlisted loopback port');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testExecuteRejectsCliArguments() {
  const ports = [PG.port, 63791, 63792, 63793];
  const childEnv = minimalChildEnvironment(ports);
  const result = spawnSync(process.execPath, [
    '--trace-warnings', fileURLToPath(import.meta.url),
    '--execute', '--gate7-reviewed',
    '--redis-host-port', '63791', '--relay-port', '63792', '--api-port', '63793',
  ], { env: childEnv, encoding: 'utf8', windowsHide: true, timeout: 5000 });
  assert.equal(result.error, undefined);
  assert.notEqual(result.status, 0, 'execute must reject any CLI options before preflight/resources');
  assert.match(result.stderr, /no CLI preloads/);
  assert.doesNotMatch(result.stderr, /Docker|network create|redis-server/i);
}

async function testExecuteHardStopsSharedPostgres() {
  const ports = [PG.port, 63791, 63792, 63793];
  const childEnv = minimalChildEnvironment(ports);
  const result = spawnSync(process.execPath, [
    fileURLToPath(import.meta.url),
    '--execute', '--gate7-reviewed',
    '--redis-host-port', '63791', '--relay-port', '63792', '--api-port', '63793',
  ], { env: childEnv, encoding: 'utf8', windowsHide: true, timeout: 5000 });
  assert.equal(result.error, undefined);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /execution is disabled:.*preserved Billing PostgreSQL/i);
  assert.doesNotMatch(result.stderr, /Docker|network create|redis-server/i);
}

async function testStaticDryRunDoesNotInspectDocker() {
  const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--dry-run'], {
    env: minimalOsEnvironment(), encoding: 'utf8', windowsHide: true, timeout: 5000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.mode, 'static plan only; no Docker queries or resources');
  assert.match(plan.blocker, /isolated PG17 \+ Redis runtime/i);
  assert.equal(plan.resourcesCreated, false);
}

async function selftest() {
  const fixtures = syntheticProjection();
  assert.deepEqual(validatePgProjection(fixtures.pg), { host: '127.0.0.1', port: PG.port, containerId: PG.id });
  const redisTarget = validateRedisProjection(fixtures.redis, fixtures.redis.id, fixtures.redis.networkId, 63791);
  assert.deepEqual(redisTarget, { host: '127.0.0.1', port: 63791, containerId: fixtures.redis.id, networkId: fixtures.redis.networkId });
  assert.throws(() => validatePgProjection({ ...fixtures.pg, ports: { '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: '55491' }] } }));
  assert.throws(() => validatePgProjection({ ...fixtures.pg, ports: { '5432/tcp': [] } }), /not active in NetworkSettings\.Ports/);
  assert.throws(() => validateRedisProjection(fixtures.redis, '0'.repeat(64), fixtures.redis.networkId, 63791));
  assert.throws(() => validateRedisProjection({ ...fixtures.redis, mounts: [{ type: 'volume', destination: '/data' }] }, fixtures.redis.id, fixtures.redis.networkId, 63791));
  assert.throws(() => validateRedisProjection({ ...fixtures.redis, networkNames: [REDIS.network, PG.network] }, fixtures.redis.id, fixtures.redis.networkId, 63791));
  assert.throws(() => validateRedisProjection(fixtures.redis, fixtures.redis.id, fixtures.redis.networkId, 63792));
  const args = redisRunArgs(63791);
  assert.ok(args.includes('--pull=never'));
  assert.ok(args.includes('127.0.0.1:63791:6379/tcp'));
  assert.ok(args.includes('--cpus=0.5'));
  assert.ok(args.includes('--memory=128m'));
  assert.ok(args.includes('/data:rw,noexec,nosuid,size=32m'));
  assert.ok(!args.some((argument) => argument === '-v' || argument === '--volume'));
  const originalNodeOptions = process.env.NODE_OPTIONS;
  const originalAlertWebhook = process.env.ALERT_WEBHOOK_URL;
  process.env.NODE_OPTIONS = '--require=unexpected-preload';
  process.env.ALERT_WEBHOOK_URL = 'must-not-be-inherited';
  const childEnv = minimalChildEnvironment([55491, 63791]);
  assert.equal(childEnv.NODE_OPTIONS, `--require=${EGRESS_GUARD.replaceAll('\\', '/')}`);
  assert.equal(childEnv.OP41_R6_LOOPBACK_PORTS, '55491,63791');
  assert.equal(childEnv.ALERT_WEBHOOK_URL, undefined);
  assert.equal(childEnv.EMAIL_ENABLED, 'false');
  assert.equal(childEnv.SENTRY_ENABLED, 'false');
  assert.equal(childEnv.ALERTING_ENABLED, 'false');
  const fixtureSample = {
    syntheticPassword: 'synthetic-only-test-password',
    tenantA: { id: 'tenant-a', employeeId: 'employee-a', email: 'a@example.invalid' },
    tenantAOtherEmployee: { id: 'tenant-a', employeeId: 'employee-a2', email: 'a2@example.invalid' },
    tenantB: { id: 'tenant-b', employeeId: 'employee-b', email: 'b@example.invalid' },
  };
  const jestEnv = buildJestEnvironment([55491, 63791, 63792, 63793], 63792, 63793, 'runtime-db-password', fixtureSample);
  assert.equal(jestEnv.DB_USER, RUNTIME_ROLE);
  assert.equal(jestEnv.DB_PASSWORD, 'runtime-db-password');
  assert.equal(Object.keys(jestEnv).some((key) => key.startsWith('OP41_AUTH_OWNER_')), false);
  assert.deepEqual(JSON.parse(jestEnv.OP41_AUTH_FIXTURE_JSON), fixtureSample);
  assert.equal(JSON.stringify(jestEnv).includes('migration-db-password'), false);
  const redacted = sanitizedSummary('probe', {
    status: 1,
    stdout: 'FAIL secret-jwt\nTests: 1 failed, 1 total\n',
    stderr: 'runtime error secret-password\n',
  }, ['secret-jwt', 'secret-password']);
  assert.deepEqual(redacted.summaryLines, ['Tests: 1 failed, 1 total']);
  assert.equal(JSON.stringify(redacted).includes('secret-'), false);
  if (originalNodeOptions === undefined) delete process.env.NODE_OPTIONS;
  else process.env.NODE_OPTIONS = originalNodeOptions;
  if (originalAlertWebhook === undefined) delete process.env.ALERT_WEBHOOK_URL;
  else process.env.ALERT_WEBHOOK_URL = originalAlertWebhook;
  await testPreloadedChild(await reserveLoopbackPort());
  await testExecuteRejectsCliArguments();
  await testExecuteHardStopsSharedPostgres();
  await testStaticDryRunDoesNotInspectDocker();
  process.stdout.write('PASS r6 runner selftest: endpoint pins, least-privilege fixture/runtime env, no volumes, actual NODE_OPTIONS guard preload, and fail-closed legacy execution\n');
}

function dryRun() {
  const plan = {
    mode: 'static plan only; no Docker queries or resources',
    candidateHeadExpected: EXPECTED_HEAD,
    lockSha256Expected: EXPECTED_LOCK_SHA256,
    target: 'fresh PostgreSQL 17 and dedicated Redis on a new internal Docker network',
    runner: 'Node/Jest/migrations must execute in a Linux container attached only to that internal network; do not use host Node or bridge Billing networks',
    egress: 'The in-process API guard is defense in depth and does not prove zero egress for a Windows host process; require container network isolation for the integrated run.',
    blocker: 'isolated PG17 + Redis runtime design and offline dependency image require Gate7 review before any resource creation',
    resourcesCreated: false,
  };
  process.stdout.write(JSON.stringify(plan, null, 2) + '\n');
}

const mode = process.argv[2];
if (mode === '--selftest') selftest().catch((error) => {
  process.stderr.write(String(error?.stack || error) + '\n');
  process.exitCode = 1;
});
else if (mode === '--dry-run') dryRun();
else if (mode === '--execute') execute().catch((error) => {
  process.stderr.write(String(error?.message || 'OP41 Auth r6 runner failed') + '\n');
  process.exitCode = 1;
});
else fail('choose --selftest, --dry-run, or --execute');
