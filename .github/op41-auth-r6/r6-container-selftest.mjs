import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(root, name), 'utf8');
const sha256 = (name) => createHash('sha256').update(readFileSync(join(root, name), 'utf8').replace(/\r\n/g, '\n')).digest('hex').toUpperCase();

const dockerfile = read('r6-container.Dockerfile');
const runner = read('r6-container-runner.mjs');
const relay = read('r6-container-redis-relay.mjs');
const respRelay = read('r6-redis-relay.mjs');
const egressGuard = read('r6-container-egress-guard.cjs');
const coordinator = read('r6-container-coordinator.ps1');
const workflow = readFileSync(join(root, '../workflows/op41-auth-r6-isolated.yml'), 'utf8').replace(/\r\n/g, '\n');

assert.match(coordinator, /\[string\]\$ExpectedSourceSha = '066d4ad944364ea9dbcb5f49e72bc3aac53ac4d9'/);
assert.match(coordinator, /\$DockerContext = 'default'/);
assert.match(coordinator, /\$AllowedDockerEndpoints = @\('unix:\/\/\/var\/run\/docker\.sock', 'npipe:\/\/\/\/\.\/pipe\/docker_engine'\)/);
assert.match(coordinator, /\$name -ne 'default' -or \$endpoint -notin \$AllowedDockerEndpoints/);
assert.match(coordinator, /\{\{\.Server\.Version\}\}\|\{\{\.Server\.Os\}\}\|\{\{\.Server\.Arch\}\}/);
assert.match(coordinator, /\$daemonParts\[1\] -ne 'linux'/);
assert.match(coordinator, /\{\{\.Client\.Os\}\}\|\{\{\.Client\.Arch\}\}/);
assert.match(coordinator, /\$clientParts\[0\] -ne \$expectedClientOs/);
assert.match(coordinator, /\$AllowedBuildxVersions = @\('v0\.38\.1', 'v0\.39\.1'\)/);
assert.match(coordinator, /Invoke-Docker @\('buildx', 'version'\) 'Buildx version check'/);
assert.match(coordinator, /\$script:BuildxVersion = \$Matches\['version'\]/);
assert.match(coordinator, /\$script:BuildxVersion -notin \$AllowedBuildxVersions/);
assert.match(coordinator, /git -c "safe\.directory=\$safeDirectory" -C \$Backend rev-parse HEAD/);
assert.match(coordinator, /git -c "safe\.directory=\$safeDirectory" -C \$Backend status --porcelain/);
assert.match(coordinator, /\$headOutput = @\(& git -c "safe\.directory=\$safeDirectory" -C \$Backend rev-parse HEAD 2>\$null\)\s+\$headExitCode = \$LASTEXITCODE\s+\$head = \(\$headOutput \| Select-Object -First 1\)\.Trim\(\)/);
assert.match(coordinator, /\$status = @\(& git -c "safe\.directory=\$safeDirectory" -C \$Backend status --porcelain 2>\$null\)\s+\$statusExitCode = \$LASTEXITCODE/);
assert.match(coordinator, /\$safeDirectory = \[IO\.Path\]::GetFullPath\(\$CandidateRoot\)\.Replace\('\\', '\/'\)/);
assert.doesNotMatch(coordinator, /git config --global/i, 'candidate safety must not mutate global Git configuration');
assert.match(coordinator, /function Get-SafeBuildFailureCategory\(\[string\]\$RawOutput\)/);
for (const category of ['network', 'registry_auth', 'disk', 'memory', 'npm_install', 'apk_install', 'dockerfile_or_context', 'unclassified']) {
  assert.match(coordinator, new RegExp(`return '${category}'`), `missing fixed build failure category: ${category}`);
}
assert.match(coordinator, /\$script:BuildFailureOutputSha256 = \$sha/);
assert.match(coordinator, /\$diagnostic\.buildFailureCategory = \$BuildFailureCategory/);
assert.match(coordinator, /\$diagnostic\.buildOutputSha256 = \$BuildFailureOutputSha256/);
assert.match(coordinator, /if \(\$Label -eq 'isolated runner image build'/);
assert.match(coordinator, /\$script:FailureStage = 'docker_build'/);
assert.match(coordinator, /buildxVersion = \$BuildxVersion/);
assert.match(coordinator, /\$script:FailureStage = 'docker_context'/);
assert.match(coordinator, /\$buildFailureStages = @\('review', 'runid', 'candidate', 'docker_context', 'capacity', 'image', 'context_creation', 'docker_build', 'identity'\)/);
assert.match(coordinator, /stage=\$FailureStage exit_code=1/);
assert.match(coordinator, /\[Guid\]::NewGuid\(\)\.ToString\('N'\)/);
const failureHandler = coordinator.slice(coordinator.lastIndexOf('$buildFailureStages ='), coordinator.lastIndexOf('} finally {'));
assert.doesNotMatch(failureHandler, /Exception\.Message|StdOut|StdErr|rawOutput/i, 'failure diagnostics must not emit exception or process text');
const diagnosticWriter = failureHandler.slice(0, failureHandler.indexOf('[Console]::Error.WriteLine'));
assert.doesNotMatch(diagnosticWriter, /\$RunId/i, 'unvalidated run ids must not enter diagnostic fields or paths');
assert.match(diagnosticWriter, /stage = \$FailureStage; category = \$runtimeCategory; exitCode = 1/);
assert.match(coordinator, /\$RuntimeFailureStages = @\('review'.*?'evidence_copy'\)/s);
assert.match(coordinator, /\[ValidateSet\('selftest', 'build', 'run', 'preflight'\)\]/);
assert.match(coordinator, /function Invoke-NetworkPreflight/);
assert.match(coordinator, /\$Mode -eq 'preflight'\) \{\s+Invoke-NetworkPreflight/s);
assert.match(coordinator, /\$Mode -in @\('run', 'preflight'\)/);
assert.match(coordinator, /networkOrContainerCreated = \$false/);
const preflightStages = ['network_name_list', 'container_name_check', 'docker_network_list', 'docker_network_inspect', 'host_route_inventory', 'subnet_selection', 'address_plan', 'random_material', 'evidence_directory'];
for (const stage of preflightStages) {
  assert.match(coordinator, new RegExp(`'${stage}'`), `missing allowlisted preflight diagnostic stage: ${stage}`);
}
assert.match(coordinator, /'network_name_list', 'container_name_check', 'docker_network_list', 'docker_network_inspect', 'host_route_inventory', 'subnet_selection', 'address_plan', 'random_material', 'evidence_directory'\)\) \{ 'preflight' \}/);
for (const stage of preflightStages) {
  const beforePreflightProbe = new Set(readdirSync(root).filter((name) => /^r6-runtime-diagnostic-.*\.json$/.test(name)));
  const preflightProbe = spawnSync('pwsh', [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-File', join(root, 'r6-container-coordinator.ps1'),
    '-Mode', 'selftest', '-SimulateRuntimeFailureStage', stage,
  ], { cwd: root, encoding: 'utf8', timeout: 30000 });
  const preflightDiagnostics = readdirSync(root).filter((name) => /^r6-runtime-diagnostic-.*\.json$/.test(name) && !beforePreflightProbe.has(name));
  try {
    assert.equal(preflightProbe.status, 1, `preflight diagnostic seam must remain selftest-only for ${stage}`);
    assert.equal(preflightDiagnostics.length, 1, `preflight failure must write one sanitized diagnostic for ${stage}`);
    const diagnostic = JSON.parse(readFileSync(join(root, preflightDiagnostics[0]), 'utf8'));
    assert.equal(diagnostic.stage, stage);
    assert.equal(diagnostic.category, 'preflight');
    assert.equal(diagnostic.preflightResult, 'FAILED');
    assert.deepEqual(Object.keys(diagnostic).sort(), ['candidateSha', 'category', 'evidenceSha256', 'exitCode', 'lockSha256', 'mode', 'preflightResult', 'recordedAtUtc', 'stage'].sort());
    assert.doesNotMatch(JSON.stringify(diagnostic), /RunId|Exception|Password|Token|Secret|StdOut|StdErr/i);
  } finally {
    for (const name of preflightDiagnostics) unlinkSync(join(root, name));
  }
}
assert.match(coordinator, /candidateSha = \$ExpectedSourceSha; lockSha256 = \$ExpectedLockSha/);
assert.match(coordinator, /preflightResult = \$preflightResult; evidenceSha256 = \$evidenceHashes/);
assert.match(workflow, /r6-runtime-diagnostic-\*\.json/);
assert.match(workflow, /-File \$env:OP41_R6_COORDINATOR -Mode run/);
assert.match(workflow, /-Mode preflight -RunId \$runId -CandidateRoot/);
assert.match(workflow, /if: inputs\.execute == false[\s\S]*?Run diagnostic-only network preflight/);
assert.match(workflow, /Reject reused one-shot diagnostic preflight/);
assert.match(workflow, /\.diagnosticPreflight\.issuedAt/);
assert.match(workflow, /diagnosticPreflight\.runsUsed == 0/);
assert.match(workflow, /diagnosticPreflight\.runtimeAuthorizationConsumed == false/);
assert.match(workflow, /if: inputs\.execute == true[\s\S]*?Pull pinned images, then build reviewed runner image/);
assert.match(workflow, /r6-preflight-diagnostic-\*\.json/);
const priorRuntimeDiagnostics = new Set(readdirSync(root).filter((name) => /^r6-runtime-diagnostic-.*\.json$/.test(name)));
const failedRunProbe = spawnSync('pwsh', [
  '-NoLogo', '-NoProfile', '-NonInteractive', '-File', join(root, 'r6-container-coordinator.ps1'),
  '-Mode', 'run', '-RunId', 'deadbeef00', '-CandidateRoot', root,
], { cwd: root, encoding: 'utf8', timeout: 30000 });
const createdRuntimeDiagnostics = readdirSync(root).filter((name) => /^r6-runtime-diagnostic-.*\.json$/.test(name) && !priorRuntimeDiagnostics.has(name));
try {
  assert.equal(failedRunProbe.status, 1, 'runtime coordinator child must return exit 1 on the guarded review failure');
  assert.equal(createdRuntimeDiagnostics.length, 1, 'runtime failure must write one GUID-named diagnostic artifact');
  const runtimeDiagnostic = JSON.parse(readFileSync(join(root, createdRuntimeDiagnostics[0]), 'utf8'));
  assert.equal(runtimeDiagnostic.mode, 'run');
  assert.equal(runtimeDiagnostic.stage, 'review');
  assert.equal(runtimeDiagnostic.category, 'preflight');
  assert.equal(runtimeDiagnostic.exitCode, 1);
  assert.equal(runtimeDiagnostic.candidateSha, '066d4ad944364ea9dbcb5f49e72bc3aac53ac4d9');
  assert.equal(runtimeDiagnostic.lockSha256, '5036C195AE423C6BEBEBD6510DB65FB3498AB5BDD1370BC2E9BFF650DD23FBFC');
  assert.equal(runtimeDiagnostic.preflightResult, 'FAILED');
  assert.deepEqual(runtimeDiagnostic.evidenceSha256, {});
  assert.deepEqual(Object.keys(runtimeDiagnostic).sort(), ['candidateSha', 'category', 'evidenceSha256', 'exitCode', 'lockSha256', 'mode', 'preflightResult', 'recordedAtUtc', 'stage'].sort());
  assert.ok(Number.isFinite(Date.parse(runtimeDiagnostic.recordedAtUtc)));
  assert.doesNotMatch(JSON.stringify(runtimeDiagnostic), /RunId|Exception|Password|Token|Secret|StdOut|StdErr/i);
  assert.match(workflow, /path:\s*\|[\s\S]*?\.github\/op41-auth-r6\/r6-runtime-diagnostic-\*\.json/);
} finally {
  for (const name of createdRuntimeDiagnostics) unlinkSync(join(root, name));
}
const beforeAppModuleProbe = new Set(readdirSync(root).filter((name) => /^r6-runtime-diagnostic-.*\.json$/.test(name)));
const appModuleProbe = spawnSync('pwsh', [
  '-NoLogo', '-NoProfile', '-NonInteractive', '-File', join(root, 'r6-container-coordinator.ps1'),
  '-Mode', 'selftest', '-SimulateRuntimeFailureStage', 'app_module',
], { cwd: root, encoding: 'utf8', timeout: 30000 });
const appModuleDiagnostics = readdirSync(root).filter((name) => /^r6-runtime-diagnostic-.*\.json$/.test(name) && !beforeAppModuleProbe.has(name));
try {
  assert.equal(appModuleProbe.status, 1, 'internal later-stage seam must simulate a guarded app_module failure without R6 execution');
  assert.equal(appModuleDiagnostics.length, 1, 'later runtime-stage failure must write one GUID-named diagnostic');
  const appModuleDiagnostic = JSON.parse(readFileSync(join(root, appModuleDiagnostics[0]), 'utf8'));
  assert.equal(appModuleDiagnostic.stage, 'app_module');
  assert.equal(appModuleDiagnostic.category, 'auth_runtime');
  assert.equal(appModuleDiagnostic.preflightResult, 'PASSED');
  assert.equal(appModuleDiagnostic.exitCode, 1);
  assert.equal(appModuleDiagnostic.candidateSha, '066d4ad944364ea9dbcb5f49e72bc3aac53ac4d9');
  assert.deepEqual(appModuleDiagnostic.evidenceSha256, {});
  assert.doesNotMatch(JSON.stringify(appModuleDiagnostic), /RunId|Exception|Password|Token|Secret|StdOut|StdErr/i);
} finally {
  for (const name of appModuleDiagnostics) unlinkSync(join(root, name));
}

const workflowStepStart = workflow.indexOf('      - name: Execute isolated R6 AppModule/Auth proof');
const workflowStepEnd = workflow.indexOf('      - name: Record sanitized workflow-boundary diagnostic on failure', workflowStepStart);
assert.ok(workflowStepStart >= 0 && workflowStepEnd > workflowStepStart, 'runtime workflow step must be locatable for child-launch test');
const runtimeStepLines = workflow.slice(workflowStepStart, workflowStepEnd).split(/\r?\n/);
const runBlockIndex = runtimeStepLines.findIndex((line) => line.trim() === 'run: |');
assert.ok(runBlockIndex >= 0, 'runtime workflow step must have a literal script block');
const runtimeStepScript = runtimeStepLines.slice(runBlockIndex + 1)
  .map((line) => line.startsWith('          ') ? line.slice(10) : line)
  .join('\n')
  .replace(/\n+$/, '');
const wrapperWorkspace = mkdtempSync(join(tmpdir(), 'op41-r6-wrapper-selftest-'));
const wrapperDiagnosticDirectory = join(wrapperWorkspace, '.github', 'op41-auth-r6');
mkdirSync(wrapperDiagnosticDirectory, { recursive: true });
const stubCoordinator = join(wrapperWorkspace, 'coordinator-stub.ps1');
writeFileSync(stubCoordinator, 'exit 1\n', 'utf8');
try {
  const wrapperProbe = spawnSync('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', runtimeStepScript], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30000,
    env: {
      ...process.env,
      GITHUB_WORKSPACE: wrapperWorkspace,
      OP41_R6_COORDINATOR: stubCoordinator,
      OP41_R6_CANDIDATE_ROOT: wrapperWorkspace,
      OP41_R6_RUN_ID: 'deadbeef00',
    },
  });
  assert.equal(wrapperProbe.status, 1, 'workflow parent must capture the child coordinator exit 1');
  const wrapperDiagnosticPath = join(wrapperDiagnosticDirectory, 'r6-runtime-diagnostic-workflow.json');
  const wrapperDiagnostic = JSON.parse(readFileSync(wrapperDiagnosticPath, 'utf8'));
  assert.equal(wrapperDiagnostic.stage, 'coordinator_exit');
  assert.equal(wrapperDiagnostic.category, 'workflow_boundary');
  assert.equal(wrapperDiagnostic.exitCode, 1);
  assert.equal(wrapperDiagnostic.candidateSha, '066d4ad944364ea9dbcb5f49e72bc3aac53ac4d9');
  assert.equal(wrapperDiagnostic.lockSha256, '5036C195AE423C6BEBEBD6510DB65FB3498AB5BDD1370BC2E9BFF650DD23FBFC');
  assert.equal(wrapperDiagnostic.preflightResult, 'UNKNOWN');
  assert.deepEqual(wrapperDiagnostic.evidenceSha256, {});
  assert.doesNotMatch(JSON.stringify(wrapperDiagnostic), /RunId|Exception|Password|Token|Secret|StdOut|StdErr/i);
  assert.match(workflow, /path:\s*\|[\s\S]*?\.github\/op41-auth-r6\/r6-runtime-diagnostic-\*\.json/);
} finally {
  rmSync(wrapperWorkspace, { recursive: true, force: true });
}
assert.match(coordinator, /\/proc\/meminfo/);
assert.match(coordinator, /-json', '-4', 'route', 'show'/);
assert.ok(dockerfile.includes("FROM --platform=linux/amd64 public.ecr.aws/docker/library/node@sha256:afdf98210b07b586eb71fa22ba2e432e058e4cd1304d31ed60888755b8c865fb AS dependencies"));
assert.ok(dockerfile.includes("FROM --platform=linux/amd64 public.ecr.aws/docker/library/node@sha256:afdf98210b07b586eb71fa22ba2e432e058e4cd1304d31ed60888755b8c865fb AS runtime"));
assert.ok(coordinator.includes("RepoDigests"));
assert.ok(coordinator.includes("$PostgresImageId = Assert-LocalImage"));
assert.ok(coordinator.includes("$RedisImageId = Assert-LocalImage"));
assert.ok(workflow.includes("public.ecr.aws/docker/library/node@sha256:afdf98210b07b586eb71fa22ba2e432e058e4cd1304d31ed60888755b8c865fb"));
assert.ok(workflow.includes("public.ecr.aws/docker/library/postgres@sha256:66b6a97eac1771fc78bd201b918b4253859f436c6913aeede97bd5366cce89ae"));
assert.ok(workflow.includes("public.ecr.aws/docker/library/redis@sha256:b1addbe72465a718643cff9e60a58e6df1841e29d6d7d60c9a85d8d72f08d1a7"));
assert.match(dockerfile, /npm ci --include=dev --omit=optional --no-audit --no-fund/);
assert.doesNotMatch(dockerfile, /COPY\s+backend\/node_modules/i, 'host node_modules must never enter the Linux image');
assert.match(dockerfile, /org\.opencontainers\.image\.revision/);
assert.match(dockerfile, /io\.pubsystem\.op41\.lock-sha256/);
assert.match(dockerfile, /ENTRYPOINT \["node", "/);
assert.doesNotMatch(dockerfile, /^\s*(?:EXPOSE|VOLUME)\b/im);
assert.match(dockerfile, /COPY --chown=node:node r6-redis-relay\.mjs \/opt\/op41\/r6-redis-relay\.mjs/);
assert.match(dockerfile, /COPY --chown=node:node r6-container-egress-guard\.cjs \/opt\/op41\/r6-container-egress-guard\.cjs/);
assert.doesNotMatch(dockerfile, /COPY .*r6-egress-guard\.cjs \/opt\/op41\/r6-egress-guard\.cjs/);
assert.match(dockerfile, /COPY --chown=node:node backend\/test\/jest-e2e\.json/);
assert.match(dockerfile, /COPY --chown=node:node backend\/test\/auth-socket-session\.synthetic\.e2e-spec\.ts/);
assert.match(dockerfile, /COPY --chown=node:node backend\/test\/helpers\/assert-safe-test-database\.ts/);
assert.doesNotMatch(dockerfile, /COPY --chown=node:node backend\/test \.\/test/);

assert.match(coordinator, /ValidateSet\('selftest', 'build', 'run', 'preflight'\)/);
assert.match(coordinator, /Mode = 'selftest'/);
assert.match(coordinator, /if \(-not \$Gate7Reviewed -or -not \$BuildAuthorized\)/);
assert.match(coordinator, /if \(-not \$Gate7Reviewed -or -not \$Execute\)/);
assert.match(coordinator, /--pull=false/);
const buildInvocation = coordinator.slice(coordinator.indexOf('$buildOutput = Invoke-Docker'), coordinator.lastIndexOf("'isolated runner image build'"));
assert.match(buildInvocation, /'build', '--pull=false', '--platform=linux\/amd64', '--resource=memory=3g', '--resource=cpu-quota=200000', '--resource=cpu-period=100000', '--network=default', '--no-cache'/);
assert.doesNotMatch(buildInvocation, /--pull=never/, 'Buildx build pull flag must use a Boolean value; pinned images are preflighted locally');
assert.doesNotMatch(buildInvocation, /--memory=3g|--cpus=2/, 'BuildKit build resources must use supported --resource flags');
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
assert.match(coordinator, /if \(\$Mode -eq 'run'\) \{ Assert-RuntimeReviewScope \$review \}/);
assert.match(coordinator, /\$Review\.runtimeApproved -ne \$true -or \$Review\.approvalScope -ne 'RUNTIME_R6'/);
assert.match(coordinator, /r6-container-freeze-manifest\.json/);
assert.match(coordinator, /op41-auth-r6-isolated\.yml/);
assert.match(coordinator, /'r6-redis-relay\.mjs' =/);
assert.match(coordinator, /'r6-container-egress-guard\.cjs' =/);
assert.match(coordinator, /Assert-LocalImage \$PostgresImage/);
assert.match(coordinator, /Assert-LocalImage \$RedisImage/);
assert.match(coordinator, /Assert-Candidate/);
assert.match(coordinator, /Assert-Resources 'run'/);
assert.match(coordinator, /R6_FIXTURE_MANIFEST_B64:/);
assert.match(coordinator, /'--env=OP41_R6_INTERNAL_ROLE=migration'/);
assert.match(coordinator, /'--env=OP41_R6_INTERNAL_ROLE=jest'/);
assert.match(coordinator, /'--env=OP41_R6_LOOPBACK_PORTS='/);
assert.match(coordinator, /'--env=OP41_R6_LOOPBACK_PORTS=16379,39001'/);
assert.match(egressGuard, /migration: \[5432\]/);
assert.match(egressGuard, /jest: \[5432, 6379\]/);
assert.match(egressGuard, /OP41_R6_INTERNAL_ROLE/);
assert.doesNotMatch(egressGuard, /exactly the pinned PostgreSQL and Redis endpoints/);
const guardPath = join(root, 'r6-container-egress-guard.cjs');
const guardBootstrap = {
  NODE_OPTIONS: `--require=${guardPath}`,
  OP41_R6_INTERNAL_NETWORK: '1',
};
const probeGuardConfiguration = (role, targets, loopbackPorts) => spawnSync(process.execPath, ['-e', ''], {
  encoding: 'utf8',
  env: {
    PATH: process.env.PATH,
    SYSTEMROOT: process.env.SYSTEMROOT,
    ...guardBootstrap,
    OP41_R6_INTERNAL_ROLE: role,
    OP41_R6_INTERNAL_TARGETS: JSON.stringify(targets),
    OP41_R6_LOOPBACK_PORTS: loopbackPorts,
  },
});
const pgTarget = { host: '172.29.240.2', port: 5432 };
const redisTarget = { host: '172.29.240.3', port: 6379 };
assert.equal(probeGuardConfiguration('migration', [pgTarget], '').status, 0, 'migration guard must accept PostgreSQL with no loopback ports');
assert.equal(probeGuardConfiguration('jest', [pgTarget, redisTarget], '16379,39001').status, 0, 'Jest guard must accept PostgreSQL, Redis, and the two fixed loopback relays');
assert.notEqual(probeGuardConfiguration('migration', [pgTarget, redisTarget], '').status, 0, 'migration guard must reject Redis access');
assert.notEqual(probeGuardConfiguration('jest', [pgTarget], '16379,39001').status, 0, 'Jest guard must reject missing Redis endpoint');
assert.notEqual(probeGuardConfiguration('migration', [pgTarget], '16379').status, 0, 'migration guard must reject loopback ports');
assert.notEqual(probeGuardConfiguration('jest', [pgTarget, redisTarget], '16379').status, 0, 'Jest guard must reject an incomplete loopback allowlist');
assert.doesNotMatch(coordinator, /GRANT\s+SELECT\s*,\s*INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON\s+ALL\s+TABLES/i);
assert.doesNotMatch(coordinator, /GRANT\s+USAGE\s*,\s*SELECT\s*,\s*UPDATE\s+ON\s+ALL\s+SEQUENCES/i);
assert.match(coordinator, /GRANT UPDATE \(status, terminal_online, ultimo_login_at, ultimo_terminal\)/);
assert.match(coordinator, /GRANT UPDATE \(revoked, "revokedAt", "revokedByIp", "replacedByToken"\)/);
assert.match(coordinator, /has_table_privilege\('\$runtimeUser', c\.oid, p\.privilege_type\)/);
assert.match(coordinator, /has_column_privilege\('\$runtimeUser', c\.oid, a\.attnum, 'UPDATE'\)/);
assert.match(coordinator, /pg_auth_members WHERE member = \(SELECT oid FROM pg_roles WHERE rolname = '\$runtimeUser'\)/);
assert.match(coordinator, /REVOKE TEMP ON DATABASE `\"\$dbName`\" FROM PUBLIC/);
assert.match(coordinator, /NOBYPASSRLS NOINHERIT/);
assert.match(coordinator, /rolinherit \|\| '\|' \|\| rolcanlogin/);

assert.match(workflow, /workflow_dispatch:/);
assert.match(workflow, /permissions:\n  contents: read\n  actions: read/);
assert.match(workflow, /Reject reused single-run approval[\s\S]*?GITHUB_RUN_ATTEMPT[\s\S]*?runtimeApproval\.issuedAt[\s\S]*?created_at >= \$issued[\s\S]*?workflow_dispatch already consumed this single-run approval/);
assert.match(workflow, /066d4ad944364ea9dbcb5f49e72bc3aac53ac4d9/);
assert.match(workflow, /description: Exact immutable candidate commit SHA[\s\S]*?options:[\s\S]*?- 066d4ad944364ea9dbcb5f49e72bc3aac53ac4d9/);
assert.match(workflow, /test "\$INPUT_CANDIDATE_REF" = 066d4ad944364ea9dbcb5f49e72bc3aac53ac4d9/);
assert.match(workflow, /r6-container-gate7-review\.json/);
assert.match(workflow, /runtimeApproved[\s\S]*?RUNTIME_R6[\s\S]*?no images will be pulled/);
assert.match(workflow, /hashlib\.sha256\(path\.read_bytes\(\)\)[\s\S]*?R6 frozen file hash mismatch/);
assert.match(workflow, /persist-credentials: false/);
assert.match(workflow, /actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1/);
assert.match(workflow, /ref: \$\{\{ inputs\.candidate_ref \}\}[\s\S]*?token: \$\{\{ github\.token \}\}[\s\S]*?persist-credentials: false[\s\S]*?path: op41-auth-r6-candidate/);
assert.match(workflow, /test "\$\(git -C "\$candidate" rev-parse HEAD\)" = "\$CANDIDATE_SHA"/);
assert.match(workflow, /Run frozen R6 policy selftest before image work[\s\S]*?node \.github\/op41-auth-r6\/r6-container-selftest\.mjs[\s\S]*?Pull pinned images/);
assert.match(workflow, /actions\/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9/);
const artifactStepStart = workflow.indexOf('      - name: Preserve sanitized R6 handoff');
assert.ok(artifactStepStart >= 0, 'sanitized artifact step must remain present');
const artifactStep = workflow.slice(artifactStepStart);
assert.match(artifactStep, /if-no-files-found: error/);
assert.match(artifactStep, /include-hidden-files: true/);
const fallbackStepStart = workflow.indexOf('      - name: Record sanitized workflow-boundary diagnostic on failure');
assert.ok(fallbackStepStart >= 0, 'failed runs without an existing diagnostic must produce a sanitized fallback');
const fallbackStep = workflow.slice(fallbackStepStart, artifactStepStart);
assert.match(fallbackStep, /if: failure\(\)/);
assert.match(fallbackStep, /workflow_boundary/);
assert.match(fallbackStep, /r6-\$\{prefix\}-diagnostic-workflow\.json/);
const fallbackRunIndex = fallbackStep.indexOf('        run: |');
assert.ok(fallbackRunIndex >= 0, 'fallback step must have an executable script');
const fallbackScriptLines = [];
for (const line of fallbackStep.slice(fallbackRunIndex).split(/\r?\n/).slice(1)) {
  if (line.startsWith('      - name:')) break;
  if (line.length > 0 && !line.startsWith('          ')) break;
  fallbackScriptLines.push(line.length > 0 ? line.slice(10) : '');
}
const fallbackScript = fallbackScriptLines.join('\n').trimEnd();
const fallbackBash = process.platform === 'win32'
  ? join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'bash.exe')
  : 'bash';
for (const testCase of [
  { execute: 'false', mode: 'preflight', file: 'r6-preflight-diagnostic-workflow.json' },
  { execute: 'true', mode: 'run', file: 'r6-runtime-diagnostic-workflow.json' },
]) {
  const fallbackWorkspace = mkdtempSync(join(tmpdir(), 'op41-r6-fallback-selftest-'));
  mkdirSync(join(fallbackWorkspace, '.github', 'op41-auth-r6'), { recursive: true });
  try {
    const fallbackProbe = spawnSync(fallbackBash, ['-c', fallbackScript], {
      cwd: fallbackWorkspace,
      encoding: 'utf8',
      timeout: 30000,
      env: { ...process.env, INPUT_EXECUTE: testCase.execute },
    });
    assert.equal(fallbackProbe.status, 0, 'sanitized fallback command must succeed for ' + testCase.mode);
    const fallbackPath = join(fallbackWorkspace, '.github', 'op41-auth-r6', testCase.file);
    const fallbackDiagnostic = JSON.parse(readFileSync(fallbackPath, 'utf8'));
    assert.equal(fallbackDiagnostic.mode, testCase.mode);
    assert.equal(fallbackDiagnostic.stage, 'workflow_boundary');
    assert.equal(fallbackDiagnostic.category, 'workflow_boundary');
    assert.equal(fallbackDiagnostic.exitCode, 1);
    assert.equal(fallbackDiagnostic.candidateSha, '066d4ad944364ea9dbcb5f49e72bc3aac53ac4d9');
    assert.equal(fallbackDiagnostic.lockSha256, '5036C195AE423C6BEBEBD6510DB65FB3498AB5BDD1370BC2E9BFF650DD23FBFC');
    assert.equal(fallbackDiagnostic.preflightResult, 'UNKNOWN');
    assert.deepEqual(fallbackDiagnostic.evidenceSha256, {});
    assert.match(fallbackDiagnostic.recordedAtUtc, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    assert.deepEqual(Object.keys(fallbackDiagnostic).sort(), ['candidateSha', 'category', 'evidenceSha256', 'exitCode', 'lockSha256', 'mode', 'preflightResult', 'recordedAtUtc', 'stage'].sort());
  } finally {
    rmSync(fallbackWorkspace, { recursive: true, force: true });
  }
}
const artifactPathBlock = artifactStep.match(/^\s+path:\s*\|\s*\r?\n([\s\S]*?)(?=^\s+if-no-files-found:)/m)?.[1];
assert.ok(artifactPathBlock, 'artifact upload must use an explicit path allowlist');
const artifactPaths = artifactPathBlock.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
assert.deepEqual(artifactPaths, [
  '.github/op41-auth-r6/r6-container-build-*.json',
  '.github/op41-auth-r6/r6-build-diagnostic-*.json',
  '.github/op41-auth-r6/r6-runtime-diagnostic-*.json',
  '.github/op41-auth-r6/r6-preflight-diagnostic-*.json',
  '.github/op41-auth-r6/evidence-r6-container-*/HANDOFF.json',
  '.github/op41-auth-r6/evidence-r6-container-*/auth-http-sid-lookup/*.json',
]);
assert.doesNotMatch(artifactPathBlock, /\.github\/op41-auth-r6\/\*\*/);
assert.match(workflow, /docker-ce=\$engine_version/);
assert.match(workflow, /containerd\.io=\$containerd_version/);
assert.match(workflow, /engine_version='5:29\.9\.3-1~ubuntu\.24\.04~noble'/);
assert.match(workflow, /containerd_version='2\.4\.3-1~ubuntu\.24\.04~noble'/);
assert.match(workflow, /buildx_version='0\.39\.1-1~ubuntu\.24\.04~noble'/);
assert.match(workflow, /9DC858229FC7DD38854AE2D88D81803C0EBFCD88/);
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
assert.match(runner, /GUARD_PATH = '\/opt\/op41\/r6-container-egress-guard\.cjs'/);
assert.match(runner, /OP41_R6_INTERNAL_ROLE: internalRole/);
assert.match(runner, /OP41_R6_INTERNAL_ROLE: 'migration'/);
assert.match(runner, /internalRole: 'jest'/);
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


