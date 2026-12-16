import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(root, name), 'utf8');
const sha256 = (name) => createHash('sha256').update(readFileSync(join(root, name))).digest('hex').toUpperCase();

const dockerfile = read('r6-container.Dockerfile');
const runner = read('r6-container-runner.mjs');
const relay = read('r6-container-redis-relay.mjs');
const respRelay = read('r6-redis-relay.mjs');
const coordinator = read('r6-container-coordinator.ps1');
const workflow = readFileSync(join(root, '../workflows/op41-auth-r6-isolated.yml'), 'utf8');

assert.match(coordinator, /\[string\]\$ExpectedSourceSha = 'f0cd51f683c037d06f4c710c5e14b855376bce06'/);
assert.match(coordinator, /\$DockerContext = 'default'/);
assert.match(coordinator, /\$DockerEndpoint = 'unix:\/\/\/var\/run\/docker\.sock'/);
assert.match(coordinator, /\/proc\/meminfo/);
assert.match(coordinator, /-json', '-4', 'route', 'show'/);
assert.match(dockerfile, /FROM --platform=linux\/amd64 node:20-alpine@sha256:fb4cd12c85ee03686f6af5362a0b0d56d50c58a04632e6c0fb8363f609372293 AS dependencies/);
assert.match(dockerfile, /FROM --platform=linux\/amd64 node:20-alpine@sha256:fb4cd12c85ee03686f6af5362a0b0d56d50c58a04632e6c0fb8363f609372293 AS runtime/);
assert.match(dockerfile, /npm ci --include=dev --omit=optional --no-audit --no-fund/);
assert.doesNotMatch(dockerfile, /COPY\s+backend\/node_modules/i, 'host node_modules must never enter the Linux image');
assert.match(dockerfile, /org\.opencontainers\.image\.revision/);
assert.match(dockerfile, /io\.pubsystem\.op41\.lock-sha256/);
assert.match(dockerfile, /ENTRYPOINT \["node", "/);
assert.doesNotMatch(dockerfile, /^\s*(?:EXPOSE|VOLUME)\b/im);
assert.match(dockerfile, /COPY --chown=node:node r6-redis-relay\.mjs \/opt\/op41\/r6-redis-relay\.mjs/);
assert.match(dockerfile, /COPY --chown=node:node backend\/test\/jest-e2e\.json/);
assert.match(dockerfile, /COPY --chown=node:node backend\/test\/auth-socket-session\.synthetic\.e2e-spec\.ts/);
assert.match(dockerfile, /COPY --chown=node:node backend\/test\/helpers\/assert-safe-test-database\.ts/);
assert.doesNotMatch(dockerfile, /COPY --chown=node:node backend\/test \.\/test/);

assert.match(coordinator, /ValidateSet\('selftest', 'build', 'run'\)/);
assert.match(coordinator, /Mode = 'selftest'/);
assert.match(coordinator, /if \(-not \$Gate7Reviewed -or -not \$BuildAuthorized\)/);
assert.match(coordinator, /if \(-not \$Gate7Reviewed -or -not \$Execute\)/);
assert.match(coordinator, /--pull=never/);
assert.match(coordinator, /--internal/);
assert.match(coordinator, /--ipv6=false/);
assert.match(coordinator, /com\.docker\.network\.bridge\.gateway_mode_ipv4=isolated/);
assert.match(coordinator, /29\.9\.3/);
assert.match(coordinator, /Get-NetRoute/);
assert.match(coordinator, /Assert-NetworkMembership/);
assert.match(coordinator, /Invoke-Docker\s+@\('exec'/, 'database provisioning must use docker exec');
assert.match(coordinator, /POSTGRES_HOST_AUTH_METHOD=scram-sha-256/);
assert.match(coordinator, /POSTGRES_INITDB_ARGS=--auth-local=peer --auth-host=scram-sha-256/);
assert.match(coordinator, /'--env=POSTGRES_PASSWORD'/);
assert.match(coordinator, /-ProcessEnvironment @\{ POSTGRES_PASSWORD = \$postgresAdminPassword \}/);
assert.doesNotMatch(coordinator, /POSTGRES_HOST_AUTH_METHOD=trust/);
assert.match(coordinator, /function Assert-NoPostgresAdminCredential/);
assert.match(coordinator, /Assert-NoPostgresAdminCredential \$migrationId/);
assert.match(coordinator, /Assert-NoPostgresAdminCredential \$appId/);
assert.match(coordinator, /'helpers\/assert-safe-test-database\.ts'/);
for (const forbidden of [
  /'--publish'/i, /'-p'/i, /'--volume'/i, /'--mount'/i,
  /'--add-host'/i, /'--network=host'/i, /host-gateway/i,
]) assert.doesNotMatch(coordinator, forbidden, `forbidden Docker option appears: ${forbidden}`);
assert.match(coordinator, /foreach \(\$mount in @\(\$container\.Mounts\)\)/);
assert.match(coordinator, /Destination -eq '\/var\/run\/docker\.sock'/, 'a Docker socket mount must fail closed');
assert.match(coordinator, /--tmpfs/);
assert.match(coordinator, /--memory=/);
assert.match(coordinator, /--cpus=/);
assert.match(coordinator, /Assert-ReviewManifest/);
assert.match(coordinator, /r6-container-freeze-manifest\.json/);
assert.match(coordinator, /op41-auth-r6-isolated\.yml/);
assert.match(coordinator, /'r6-redis-relay\.mjs' =/);
assert.match(coordinator, /'r6-egress-guard\.cjs' =/);
assert.match(coordinator, /Assert-LocalImage \$PostgresImage/);
assert.match(coordinator, /Assert-LocalImage \$RedisImage/);
assert.match(coordinator, /Assert-Candidate/);
assert.match(coordinator, /Assert-Resources 'run'/);
assert.match(coordinator, /R6_FIXTURE_MANIFEST_B64:/);

assert.match(workflow, /workflow_dispatch:/);
assert.match(workflow, /permissions:\n  contents: read/);
assert.match(workflow, /f0cd51f683c037d06f4c710c5e14b855376bce06/);
assert.match(workflow, /refs\/heads\/op41\/r6-candidate-f0cd51f/);
assert.match(workflow, /r6-container-gate7-review\.json/);
assert.match(workflow, /persist-credentials: false/);
assert.match(workflow, /actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1/);
assert.match(workflow, /actions\/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9/);
assert.match(workflow, /docker-ce=\$engine_version/);
assert.match(workflow, /containerd\.io=\$containerd_version/);
assert.match(workflow, /engine_version='5:29\.9\.3-1~ubuntu\.24\.04~noble'/);
assert.match(workflow, /containerd_version='2\.4\.3-1~ubuntu\.24\.04~noble'/);
assert.match(workflow, /systemctl enable --now docker/);
assert.match(workflow, /docker info --format/);
assert.doesNotMatch(workflow, /refs\/pull\/526\/head/);
assert.doesNotMatch(workflow, /pull_request_target|secrets\./i);
assert.match(workflow, /6291456/);
assert.match(workflow, /12582912/);

assert.match(runner, /mode === 'migrate-seed'/);
assert.match(runner, /mode === 'jest'/);
assert.match(runner, /exactKeys\(config, \[/);
assert.match(runner, /migration\/owner\/admin fields reached the Jest container/);
assert.match(runner, /OP41_AUTH_FIXTURE_JSON/);
assert.match(runner, /runtimePassword/);
assert.match(runner, /async function verifyRuntimeDatabaseIdentity/);
assert.match(runner, /user: 'postgres', password: config\.runtimePassword/);
assert.match(runner, /authError\?\.code !== '28P01'/);
assert.match(runner, /R6_RUNTIME_ROLE_PREFLIGHT:PASS/);
assert.doesNotMatch(runner, /postgresAdminPassword|POSTGRES_PASSWORD/i);
assert.match(runner, /syntheticPassword/);
assert.match(runner, /DB_BOOTSTRAP_CONFIRM/);
assert.match(runner, /sanitizedOutputSha256/);
assert.doesNotMatch(runner, /process\.env\.DATABASE_URL\s*=/);
assert.match(relay, /127\.0\.0\.1/);
assert.match(relay, /approvedUpstream/);
assert.match(relay, /port === 6379/);
assert.doesNotMatch(relay, /localhost|dns\.|lookup\(/i);
assert.match(respRelay, /function encodeRespCommand/);
assert.match(respRelay, /function parseRespReply/);
assert.match(coordinator, /r6-redis-relay\.mjs/);

const oldArtifactHashes = {
  'r6-runner.mjs': '133282266B37D29AB78FC140592DA0B83295B5A454AF3B83DA6267BA13FC7F4F',
  'r6-egress-guard.cjs': '729D6E516E3D3D0230E5613356CDBC2CE71A8E21E6119790BB57FFDE9A0200C0',
  'r6-egress-guard-selftest.cjs': 'F9E97F85838DD6AA46A979689870BC0B28AEFFDC032799C19FF06CD93772AC20',
  'r6-launch.ps1': 'E723FE988C57B666DE8134466BDEF8086B6093541F048DCB5747D677BD6096E7',
};
for (const [name, expected] of Object.entries(oldArtifactHashes)) {
  assert.equal(sha256(name), expected, `${name} was changed; preserving the prior r6 artifacts is required`);
}

function ipv4Number(ip) {
  const parts = ip.split('.').map(Number);
  assert.equal(parts.length, 4);
  assert.ok(parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255));
  return parts.reduce((value, part) => value * 256 + part, 0);
}

function range(cidr) {
  const [ip, prefixText] = cidr.split('/');
  const prefix = Number(prefixText);
  assert.ok(Number.isInteger(prefix) && prefix > 0 && prefix <= 32);
  const size = 2 ** (32 - prefix);
  const start = Math.floor(ipv4Number(ip) / size) * size;
  return [start, start + size - 1];
}

function overlaps(left, right) {
  const [leftStart, leftEnd] = range(left);
  const [rightStart, rightEnd] = range(right);
  return leftStart <= rightEnd && rightStart <= leftEnd;
}

const candidates = [
  '172.29.240.0/28', '172.29.240.16/28', '172.29.240.32/28',
  '172.29.240.48/28', '172.29.240.64/28', '172.29.240.80/28',
];
for (let i = 0; i < candidates.length; i += 1) {
  for (let j = i + 1; j < candidates.length; j += 1) assert.equal(overlaps(candidates[i], candidates[j]), false);
}
assert.equal(overlaps(candidates[0], '172.29.240.8/29'), true);
assert.equal(ipv4Number('172.29.240.0') + 2, ipv4Number('172.29.240.2'));
assert.equal(ipv4Number('172.29.240.0') + 5, ipv4Number('172.29.240.5'));

process.stdout.write('PASS r6 container local policy selftest: pinned images, source/lock labels, role separation, internal-network isolation controls, no host mounts/ports/socket, preserved legacy hashes, and CIDR overlap logic\n');
