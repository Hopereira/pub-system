# Op41 lab-v2 launcher and rollback audit

Date: 2026-12-06. Scope: synthetic lab launcher only. The live lab was not restarted or modified during this audit.

## Launcher preflight delta

`Start-Op41Lab.ps1` now verifies the backend image immediately before the first Compose startup command. It requires local image ID `sha256:b4a7b039662838670256712fcde694919d41129f6355d334874ec84b9a9508b8` and OCI revision `6d5bdf8ef825c4259339f47f88892bb2a5de9141`. A missing image or a tag that resolves to different identity fails before PostgreSQL or Redis is started. On this host, formatted Docker inspection matched both expected values. The mismatch path was confirmed by source-order inspection; it was not simulated by retagging the shared image.

## Validation

- PowerShell parser: all seven lab scripts passed.
- `docker compose config --quiet`: passed against the existing protected environment file; output did not contain expanded configuration.
- `git diff --check`: passed for the audited changes.
- Script scan: no `docker compose down -v`, volume removal, or prune command exists in the lab scripts/manifest.
- The stop script targets only the project read from ACL-protected `compose.env`; it uses Compose `stop`, retains project volumes/networks, and stops the TLS proxy only after listener, script hash, executable, and process owner checks.
- The start script restarts named PostgreSQL/Redis/backend services, runs migrations and official seed, and waits for backend readiness. This reuses the project's existing DB volume; it does not restore database contents or establish rollback of data.
- Existing authenticated runtime evidence from the coordinator records a stop/start cycle with PostgreSQL/Redis/migrations/readiness and HTTPS SUPER_ADMIN/ADMIN login/BFF checks; this audit did not repeat it.

## Browser rendering check

Using installed Playwright/Chromium, normal TLS validation, and the protected synthetic SUPER_ADMIN identity, I submitted the actual `/login` form so the React `AuthContext` was updated. The browser reached `/super-admin`; `/super-admin/pagamentos` returned 200 with visible H1 `Pagamentos SaaS`, and `/super-admin/planos` returned 200 with visible H1 `Planos e Faturamento`. No page errors were observed. Directly calling the login API from `page.evaluate` had returned successful BFF statuses but did not update React state and was not a valid UI-navigation check.

## Isolated clone follow-up

The first temporary clone exposed a seed target bug: the generated `seed.env` still used the default PostgreSQL host port `55493`, even though that clone published PostgreSQL on `55494`. Its seed exited with a password-authentication failure before the `DataSource.initialize()` success marker. The seed implementation opens the database before its first query or write. A read-only count in the original synthetic database found zero tenant rows and zero employee rows matching the first clone's generated identities. The failed clone was stopped by its unique Compose project; its volumes and networks were retained.

The launcher scripts now accept unique host ports at config generation, write the selected PostgreSQL host port into `seed.env`, and fail closed unless the seed host, port, migrator role, and database match the protected Compose config. After the project starts, a second guard checks that Compose publishes the project PostgreSQL service on the expected loopback port and queries `current_database()` inside that service before launching the official seed.

A second disposable configuration used its own project `op41-lab-v2-f3cb0c3028`, ports `55495/3002/3014`, subnets `10.249.47.0/24` through `10.249.49.0/24`, and protected configuration. Config generation and `docker compose config --quiet` passed. Setting its seed port to the active lab's `55493` caused the new preflight guard to fail before creating any container. With the corrected target, an intentionally invalid seed password produced a password-authentication failure; the clone's host binding and `current_database()` identity both matched the clone, and the seed did not reach its connected marker. The clone was then stopped by its named stop script, which left the existing TLS proxy untouched; its volumes, containers, and networks remain stopped and preserved.

The generator now also accepts a localhost TLS origin, so a later frontend clone can use its own loopback proxy port. Static frontend/provisioner copies were prepared to use the clone proxy on `127.0.0.1:3444` forwarding to frontend `3015`; their proxy script path and SHA pin were checked. A Playwright helper was syntax-checked; it reads synthetic identities from the protected directory, submits the actual login form, checks the two visible headings and BFF statuses, and emits statuses/booleans only. No frontend or TLS proxy was started.

## Immutable backend candidate pin support

`New-Op41Lab.ps1` and `Start-Op41Lab.ps1` now accept an exact backend context, full 40-character revision, local image tag, and immutable image ID. Config generation requires the context's Git HEAD to equal the requested revision and the local image's ID plus `org.opencontainers.image.revision` label to match. Those values are written to the ACL-protected `compose.env`; Compose uses the one image value for migrations and backend, while the official host-side seed uses that same backend context. Start rechecks all four pins before its first Compose action; supplied start arguments must exactly match the protected config. It also statically verifies that Compose migrate/backend both consume the protected image variable. Legacy pinless config is restricted to the fixed 6d5bdf8e context/tag/ID/revision.

Static verification used a stub Docker executable that returned a fake immutable ID/OCI revision and blocked all Compose commands. Generation from the then-current candidate HEAD `66024120bc12e29d484f518608fc4259119495c2` recorded matching pins; Compose `config --quiet` passed; a deliberately wrong Start revision was rejected; and a matching pin passed the Compose image contract check and reached the stubbed Compose boundary without creating services. A requested revision that differed from Git HEAD failed before creating its secret directory, and the existing real 6d5bdf8e image generated a default protected pin. These checks do not verify a real candidate image build or runtime. Before any candidate build, recheck that its Git worktree HEAD still equals the requested revision; the integrated candidate worktree advanced from f4cf565b to 6602412 during this session.

Follow-up static guard change: `LabSubnet`, `AppSubnet`, and `SeedSubnet` are protected Compose inputs, defaulting to the existing `10.249.41/42/43.0/24` values. Compose now interpolates those values. Start enumerates Docker network names/CIDRs before service actions and rejects any overlapping IPv4 range unless it exactly matches the expected network name and CIDR for this same Compose project. New/Start/StartFrontend require frontend Git HEAD to match the pinned backend revision and require the context to be the checkout's `frontend` directory. Candidate was later advanced; see the current runtime staging section below.

The real seed and a second start after stop remain pending coordinator resource clearance. The first clone's PostgreSQL/Redis migrations and backend readiness succeeded, but its seed failure means that run does not certify the full launcher lifecycle. The second clone passed the invalid-auth destination check but has not executed the real seed. A third config-only clone was generated with its own ports/origin and subnets reserved in its copied Compose file; no services were created for it. Do not treat restart/recovery as fully certified until the coordinator authorizes the final isolated cycle.

The working tree has unrelated pre-existing changes; only the launcher script, verification manifest, and this audit note were selected for the local commit.

## Next approved runtime sequence

The prepared config-only project is `op41-lab-v2-a3a60a5ae6`, with PostgreSQL/backend/frontend/TLS ports `55496/3003/3015/3444`; its copied Compose manifest assigns `10.249.50.0/24`, `10.249.51.0/24`, and `10.249.52.0/24`. Its protected config is under `%TEMP%\pubsystem-op41-lab-v2-ui-config-check\<project>`; use the generated path without printing file contents. Do not reuse the older failed clone configs.

After coordinator release and a fresh resource check, execute this order against that clone only:

1. Run the clone `Start-Op41Lab.ps1` with its protected config path. Require migration success, backend readiness, the guarded Compose PostgreSQL binding and database identity, NOBYPASSRLS roles, and the single BASIC plan row at the approved monthly fixture value.
2. Confirm Redis returns `PONG` and healthy status. Check the PostgreSQL subscription table FORCE RLS/policy catalog state, then run only the reviewed synthetic tenant A/B RLS fixture procedure; keep both tenants and fixture rows confined to this clone.
3. Run clone `Start-Op41LabFrontend.ps1`; it uses the pinned loopback TLS proxy on 3444 and frontend port 3015. Run `Verify-Op41CloneUi.js` with the protected config path. Accept only login/BFF statuses, expected heading booleans, and zero page errors. Do not capture page text, cookies, or screenshots.
4. Stop with the clone `Stop-Op41Lab.ps1`. Confirm the services are exited and its two named volumes and three named networks remain. Start the same project again, repeat readiness, Redis, RLS, and browser checks, and stop it again.

Do not use `down`, `down -v`, volume/network removal, or prune. No provider credentials or MP calls belong in this sequence. Leave clone containers stopped and persistent resources preserved after the approved cycle.

## Runtime staging for candidate 308dfd75

Current integrated candidate is `308dfd75e7067defad4fd8a1dec06659dc81a980`; read-only Git checks confirmed the candidate root, `backend`, and `frontend` all report this SHA. Backend/frontend paths showed no diff; unrelated local state outside those paths was preserved. The launcher accepts this full SHA plus the image tag/ID as explicit parameters; the default 6d5bdf8e pin remains unchanged. No image build or runtime is authorized until coordinator R38 completes and releases Docker.

The existing synthetic project to pause is exactly `op41-lab-v2-d1e431650b`; do not touch `pubsystem-op41-billing-admission-pg17`. Before the future cycle, locate exactly one protected directory whose `compose.env` project line equals the target name, without printing file contents. `Stop-Op41Lab.ps1 -SecretDirectory $oldSecretDir` stops only that Compose project and its verified owner TLS proxy. It preserves volumes and networks. Its project-specific network CIDRs remain allocated after stop, so the clone must choose three other free `/24` subnets after a read-only inventory. The earlier `10.249.41/42/43.0/24` defaults are retained for legacy config; do not assume those CIDRs are free for the clone. The active project's standard ports are 55493, 3000, 3012, and 3443; stopping it is intended to release those host listeners.

After R38 release, the exact command sequence is:

```powershell
$repo = 'C:/tmp/pubsystem-gate7-retomada-07'
Set-Location $repo
$candidate = Join-Path $repo '.worktrees/op41-integrated-candidate-d894'
$expected = '308dfd75e7067defad4fd8a1dec06659dc81a980'
$actual = git -c safe.directory=$candidate -C $candidate rev-parse HEAD
if ($actual.Trim() -ne $expected) { throw 'Candidate SHA changed; stop before build.' }
$backend = Join-Path $candidate 'backend'
$frontend = Join-Path $candidate 'frontend'
$tag = 'pubsystem-backend:op41-308dfd75'
docker build --label "org.opencontainers.image.revision=$expected" -t $tag -f (Join-Path $backend 'Dockerfile.prod') $backend
$imageId = docker image inspect $tag --format '{{.Id}}'
$labSecretRoot = Join-Path $env:TEMP 'pubsystem-op41-lab-v2'
$oldProject = 'op41-lab-v2-d1e431650b'
$oldMatches = @(Get-ChildItem -LiteralPath $labSecretRoot -Directory | Where-Object {
  $envFile = Join-Path $_.FullName 'compose.env'
  if (-not (Test-Path -LiteralPath $envFile -PathType Leaf)) { return $false }
  $projectLine = Get-Content -LiteralPath $envFile | Where-Object { $_ -eq "OP41_LAB_PROJECT=$oldProject" } | Select-Object -First 1
  [bool]$projectLine
})
if ($oldMatches.Count -ne 1) { throw 'Expected exactly one protected config for the prior synthetic project.' }
$oldSecretDir = $oldMatches[0].FullName
# Read-only resource inventory; inspect only network name/CIDR and local listening port.
docker network ls -q | ForEach-Object { docker network inspect --format '{{.Name}}|{{range .IPAM.Config}}{{.Subnet}}{{end}}' $_ }
Get-NetTCPConnection -State Listen -LocalPort 55493,3000,3012,3443 -ErrorAction SilentlyContinue | Select-Object LocalAddress,LocalPort
# Stop only that directory:
& (Join-Path $repo 'artifacts/op41/lab-v2/Stop-Op41Lab.ps1') -SecretDirectory $oldSecretDir
# Confirm these listeners were released, without stopping any other owner:
$remainingListeners = @(Get-NetTCPConnection -State Listen -LocalPort 55493,3000,3012,3443 -ErrorAction SilentlyContinue)
if ($remainingListeners.Count -ne 0) { throw 'A required loopback port remains occupied; do not start the clone.' }
# Inspect all remaining networks after stop; old project CIDRs remain reserved.
docker network ls -q | ForEach-Object { docker network inspect --format '{{.Name}}|{{range .IPAM.Config}}{{.Subnet}}{{end}}' $_ }
# After a read-only port and network inventory, choose three free, distinct 10.249.x.0/24 ranges.
$labSubnet = Read-Host 'Enter a confirmed free 10.249.x.0/24 subnet for the internal data network'
$appSubnet = Read-Host 'Enter a confirmed free 10.249.x.0/24 subnet for the app network'
$seedSubnet = Read-Host 'Enter a confirmed free 10.249.x.0/24 subnet for the seed network'
$newOutput = & (Join-Path $repo 'artifacts/op41/lab-v2/New-Op41Lab.ps1') -SecretRoot $labSecretRoot -BackendContext $backend -FrontendContext $frontend -BackendRevision $expected -BackendImage $tag -BackendImageId $imageId -PostgresHostPort 55493 -BackendHostPort 3000 -FrontendHostPort 3012 -FrontendOrigin 'https://localhost:3443' -LabSubnet $labSubnet -AppSubnet $appSubnet -SeedSubnet $seedSubnet
# Read the protected directory path from New-Op41Lab's status output; never read or print its files.
$newSecretDir = ($newOutput | Where-Object { $_ -like 'Protected runtime configuration directory: *' } | Select-Object -First 1).Substring('Protected runtime configuration directory: '.Length)
& (Join-Path $repo 'artifacts/op41/lab-v2/Start-Op41Lab.ps1') -SecretDirectory $newSecretDir -BackendContext $backend -BackendRevision $expected -BackendImage $tag -BackendImageId $imageId
& (Join-Path $repo 'artifacts/op41/lab-v2/Start-Op41LabFrontend.ps1') -SecretDirectory $newSecretDir
& (Join-Path $repo 'artifacts/op41/lab-v2/Verify-Op41LabBrowser.ps1') -SecretDirectory $newSecretDir
```

Runtime success leaves the candidate clone and proxy active for owner checkout/UI. If any startup or certification gate fails, and `$newSecretDir` was created, stop only that directory with `Stop-Op41Lab.ps1`; then restore the paused synthetic project using its protected `$oldSecretDir` and `Start-Op41Lab.ps1`, followed by normal-TLS/UI verification. This rollback reuses its old volumes and does not remove resources; it may rerun the official synthetic seed. Do not restart the previous project after a successful candidate certification.

Pre-R38 static validation: candidate SHA match across backend/frontend/root PASS; launcher/browser PowerShell parsers and Node syntax PASS; local IPv4 CIDR-range helper detects a synthetic `/16` overlap and accepts a disjoint `/16`; immutable image revision/ID checks and subnet-conflict checks remain in code. Docker network CIDR availability, listener availability, image build, and Compose config for this SHA remain pending the post-R38 read-only inventory/release.

R38 runtime update: candidate `308dfd75e7067defad4fd8a1dec06659dc81a980` was rechecked across backend/frontend/root. Build tag `pubsystem-backend:op41-308dfd75` has OCI revision `308dfd75e7067defad4fd8a1dec06659dc81a980` and immutable ID `sha256:e1e9f680c9988404b7346b85aba46ce6852c549345166c8afe4d2726e3c68569`. Read-only network checks found existing `10.249.41.0/24` through `10.249.49.0/24`; `10.249.50/51/52.0/24` had no overlap. The prior synthetic project was stopped only through its protected configuration. Compose initially left its profile-only frontend running; Stop now explicitly activates the `frontend` profile and a second targeted stop left all five prior project containers exited, with two volumes and three networks preserved. Ports `55493/3000/3012/3443` were free afterward. `pubsystem-op41-billing-admission-pg17` remained running and untouched.

Protected clone config was generated at `%TEMP%\pubsystem-op41-lab-v2\op41-lab-v2-a0a4fd49d2` for project `op41-lab-v2-a0a4fd49d2`; the initial `compose config --quiet` passed. First migration attempt required `TENANT_RECOVERY_APP_ROLE`; New now writes `pubsys_app` into migration.env, and only this clone's protected migration.env was repaired in place with ACL preserved. The rerun completed five migrations, including recovery maintenance/points and RLS migrations. Backend then exited with code 1 and readiness remained HTTP 000; `Start-Op41Lab.ps1` withheld frontend and seed. Safe log extraction returned no exception class, SQLSTATE, table, constraint, or source filename; raw log text remains withheld. Required `backend.env` key names were present, protected image tag/revision/ID matched, and the backend container used that image. The clone was stopped only via its Stop script; its two volumes and three networks remain preserved. Browser, seed, plan fixture, and RLS runtime checks remain pending. No Mercado Pago/provider call occurred.

R38/R39 recovery certification: integrated candidate `5ab9c054a479dab6b86f0bad0a719ac96070484e` matched across checkout/backend/frontend. Backend image tag `pubsystem-backend:op41-5ab9c054`, immutable ID `sha256:5705e70430e0c5e6eada665b829f265ff27c9d11baa725644527ef6ca2e28251`, and OCI revision matched. A fresh project `op41-lab-v2-0b250148d3` was created on the disjoint `10.249.53.0/24`, `10.249.54.0/24`, and `10.249.55.0/24` networks with loopback-only host ports. Compose config quiet passed. PostgreSQL/Redis healthy, migrations completed, backend readiness HTTP 200, and official synthetic SUPER_ADMIN/ADMIN provisioning completed. The synthetic BASIC plan fixture has exactly one row at monthly R$59. No provider credentials/calls were configured or used.

Normal-TLS browser certification: frontend build/start completed; its first immediate host probe returned `ResponseEnded`, while retry returned HTTP 200. The pinned loopback proxy on `127.0.0.1:3443` returned `/login` HTTP 200 and both synthetic login/BFF flows succeeded. Chromium used normal certificate validation. Playwright verified SUPER_ADMIN login 201/BFF 200, ADMIN login 201/BFF 200, payments and plans HTTP 200, both actual headings visible, and zero page errors. The browser wrapper now waits for each heading to hydrate before asserting visibility.

RLS/Redis runtime: Redis `PONG`; database identity `pubsystem_op41_lab_v2`; `pubsys_app` has `BYPASSRLS=false`; `subscriptions` has row security enabled and forced. A synthetic two-tenant transaction exercised tenant A and B under the app role: each saw its own subscription row (1) and the other tenant's row (0); missing scope returned 0. All fixture inserts were rolled back. BASIC row count remained 1 and monthly price remained 59.

Restart/recovery: targeted Stop stopped only `op41-lab-v2-0b250148d3` and the owned pinned proxy; it did not remove containers, networks, or volumes. Start reran with no pending migrations, readiness HTTP 200, and official synthetic seed completed idempotently with row count 1 before/after. Frontend host probe again returned transient `ResponseEnded` immediately after start, then HTTP 200 on retry; the pinned proxy and HTTPS checks recovered. The second Playwright run repeated all PASS results above. Final candidate state is intentionally active for owner checkout: frontend/backend/PostgreSQL/Redis healthy, two named volumes preserved, proxy on loopback. Prior failed `a0a4fd49d2`, prior `d1e431650b`, and billing-admission PG17 remain untouched/stopped-or-running as previously recorded. No remote or Mercado Pago/provider calls occurred.

Read-only launcher security/reproducibility audit: protected directory and all runtime inputs checked (compose/postgres/migration/backend/seed env, synthetic credentials, tenant-admin API) are non-reparse paths with protected ACLs owned by the current user and exactly two full-control principals (owner and SYSTEM). Compose config quiet passes; `providerCredentialKeyPresent=false` in protected backend config, `providerCallMade=false`, email/setup are disabled, and RLS is enabled. Live Postgres/backend/frontend bindings are loopback-only; Redis has no published host port. Postgres and Redis use project-named persistent volumes, and all three project subnets are disjoint from every other Docker network observed. The active PG17 billing project remains running. `Stop-Op41Lab.ps1` scopes stop to the project in its protected env and pinned proxy ownership, uses `compose stop` only, and contains no `down`, volume deletion, or prune path. Start validates ACL, candidate HEAD/image ID+revision, seed destination, and CIDR overlap before migration/seed; prior Stop/Start evidence proves readiness and data persistence.

One reproducibility gap was fixed in `Start-Op41LabFrontend.ps1`: the immediate frontend host probe is now retried for up to 45 seconds, because two clean starts returned a transient `ResponseEnded` before succeeding on retry. The exact extracted retry block was exercised with a mocked request that throws twice and then returns HTTP 200; it passed on attempt 3. This is a synthetic control-flow test, not a runtime restart. The four launcher scripts pass PowerShell parser validation and scoped `git diff --check`. The live clone was left untouched and active after this script-only edit; the retry was not exercised in R39 runtime.

Authenticated plan-source check: the existing protected Playwright wrapper reused its synthetic SUPER_ADMIN browser session to request `/api/proxy/plans?includeInactive=false`; response HTTP 200 reported only aggregate fixture fields: BASIC monthly price 59, active BASIC count 1, active plan count 4. These matched a sanitized PostgreSQL aggregate (4 active plans, 1 active BASIC row at 59). The endpoint check is read-only; no checkout or provider call was made. Browser smoke still passed both roles/BFF, payment/plans headings and zero page errors.

Natural scheduler observation, candidate `5ab9c054a479dab6b86f0bad0a719ac96070484e`, backend image `pubsystem-backend:op41-5ab9c054` (previously verified immutable image ID `sha256:5705e70430e0c5e6eada665b829f265ff27c9d11baa725644527ef6ca2e28251`): sanitized extraction found two natural `trial_lifecycle_orchestration_completed` events at `2026-12-06T22:00:00.077562287Z` and `2026-12-06T23:00:00.083955160Z`. Structured `mode`, `scannedCount`, and `failedCount` were unavailable from safe extraction and are intentionally not attributed to these log events. Runtime mode is classified `observe` from the protected config key-presence check (`TRIAL_LIFECYCLE_AUTOMATION_ENABLED` absent) and candidate source, whose enforcement predicate requires the exact string `true`; observe mode performs no domain transitions. The job is hourly, and the orchestrator uses a PostgreSQL advisory lock with unlock in `finally`; if lock acquisition fails, it reports `LOCK_NOT_ACQUIRED` and skips the scan. This is not a lease with TTL and does not retry immediately. The job catches orchestration exceptions without retrying in the same tick. Existing source tests cover observe-without-transition, unavailable-lock skip, and job error containment; no test was run for this task. Natural tick/runtime execution is proven, but retry or lease semantics are not. No manual trigger, restart, provider call, or persistent mutation occurred.

## Opt-in HTTPS proxy port — static validation only — 2026-12-07

Worktree `op41/proxy-port-parameter`, based on launcher HEAD `9f28d94dcf3a0bcee904cd768dce7fabc547878d`. The proxy source was copied from the reviewed script with prior SHA-256 `25AA32B1132C1B712387B6931213B7B9961F41E49A2BD55CA1D553E7C6A2510F`; the package-local implementation now has SHA-256 `3B229A993F3B245BF4F7905CB33E136227E8B84186162059FAA83D0B518EAEA5`. Its optional ports default to listener 3443, Next frontend 3012 and Socket.IO backend 3305, and the listener/upstreams remain loopback-only.

`New-Op41Lab.ps1 -ProxyPort <port>` now records the proxy port and matching HTTPS localhost origin in the protected compose env; defaults remain unchanged. Start, probes, login/BFF checks, tenant provisioning, and targeted Stop read that protected configuration and verify the local proxy script/hash, listener, process owner and port arguments. The port is required to be distinct from PostgreSQL/backend/frontend ports. No TLS validation bypass or certificate change was added.

Static validation: `Test-Op41LabProxyPort.ps1` passed PowerShell parsing for all package scripts, origin default/custom/mismatch/noncanonical cases, protected config wiring, dynamic BFF/probe/stop URLs, proxy hash pin, upstream selection, loopback bind, and port collision rejection. `git diff --check` passed. No config-generation run, Docker build/start, browser run, active-lab action or provider call occurred. Runtime with a custom proxy port remains pending C/E candidate SHA freeze; do not claim this patch was exercised by R39.
