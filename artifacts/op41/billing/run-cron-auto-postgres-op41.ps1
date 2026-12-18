param([switch]$Run, [switch]$Ephemeral)

$ErrorActionPreference = 'Stop'

# REVIEW ONLY. Do not invoke without -Run and coordinator approval.
# Mutations are limited to two fixed synthetic tenant/subscription fixtures in
# the exact *_test database below. This script does not create roles/grants,
# read payment credential columns, alter payment configuration, or call a provider.
# Acceptance covers natural cron ticks, one persisted attempt per fixture across
# two aligned contexts, backoff persistence, and restart recovery. It does not
# sample the transient lease while a claim is in flight; that remains a live-lease limitation.

$container = if ($Ephemeral) { 'pubsystem-op41-cron-runtime-20261205-k' } else { 'pubsystem-op41-billing-cron-pg-20261204-b' }
$containerImage = if ($Ephemeral) { 'sha256:17e67d7b9890c99b055ba1e0d5c5be4ec27c9d3a72bda32db24a5e5d8a85af0c' } else { 'sha256:2a0d0fe14825b0939f78a8cad5cd4e6aa68bf94d0e5dd96e24b6d23af4315545' }
$database = 'op41_billing_cancellation_test'
$hostAddress = '127.0.0.1'
$hostPort = if ($Ephemeral) { '55498' } else { '55497' }
$appRole = 'op41_billing_runner'
$expectedCommit = 'e0dcf1f21065e4d1ef063f42b75f2d8a6f23fadb'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$backend = Join-Path $root '.worktrees/op34-billing-confirmation/backend'
$worktree = Split-Path -Path $backend -Parent
$worktreeSafe = (Resolve-Path -LiteralPath $worktree).Path.Replace('\','/')
$runtimeContext = Join-Path $root 'artifacts/op41/billing/cron-auto-runtime-context.cjs'
$runId = [Guid]::NewGuid().ToString('N')
$readinessDir = Join-Path $root "artifacts/op41/billing/runtime-cron-$runId"
$fixtureTenants = @(
  @{ Id = '0a41c001-0000-4000-8000-000000000001'; Slug = 'op41-cron-a-0a41c001'; Name = 'Op41 synthetic cron tenant A' },
  @{ Id = '0a41c001-0000-4000-8000-000000000002'; Slug = 'op41-cron-b-0a41c001'; Name = 'Op41 synthetic cron tenant B' }
)
$fixtureSubscriptions = @(
  '0a41c001-0000-4000-8000-000000000011',
  '0a41c001-0000-4000-8000-000000000012'
)

function Invoke-DbRead([string]$Sql) {
  $result = docker exec $container psql -U postgres -d $database -v ON_ERROR_STOP=1 -Atqc $Sql
  if ($LASTEXITCODE -ne 0) { throw 'Allowlisted synthetic database read failed' }
  return (($result -join "`n").Trim())
}

function Invoke-DbFixtureSql([string]$Sql) {
  # Caller supplies SQL containing only the fixed fixture IDs above.
  $result = $Sql | docker exec -i $container psql -U postgres -d $database -v ON_ERROR_STOP=1 -At
  if ($LASTEXITCODE -ne 0) { throw 'Synthetic fixture SQL failed' }
  return (($result -join "`n").Trim())
}

function ConvertTo-CronReadinessRecord([string]$Json) {
  try {
    $record = $Json | ConvertFrom-Json -DateKind String -ErrorAction Stop
    $properties = @($record.PSObject.Properties.Name | Sort-Object)
    if (($properties -join ',') -ne 'job,nextTick,ready' -or $record.ready -ne $true -or $record.job -ne 'billing-cancellation-retry' -or $record.nextTick -notmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$') {
      throw 'Readiness record did not match the allowlisted contract.'
    }
    return [pscustomobject]@{ ready = $true; job = 'billing-cancellation-retry'; nextTick = [string]$record.nextTick }
  } catch {
    throw 'Cron readiness file failed the allowlisted contract.'
  }
}

function Get-CronReadiness([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return $null }
  $rawJson = $null
  try {
    $rawJson = Get-Content -LiteralPath $Path -Raw -ErrorAction Stop
    return ConvertTo-CronReadinessRecord $rawJson
  } catch {
    throw 'Cron readiness file failed the allowlisted contract.'
  } finally {
    $rawJson = $null
  }
}

function Start-CronContext([string]$Runner, [string]$ReadinessFile) {
  $nodePath = (Get-Command node.exe -ErrorAction Stop).Source
  $psi = [System.Diagnostics.ProcessStartInfo]::new()
  $psi.FileName = $nodePath
  $psi.WorkingDirectory = $backend
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  [void]$psi.ArgumentList.Add($runtimeContext)
  # The Node process receives an allowlisted environment, not the owner's full
  # environment (which could contain unrelated provider credentials).
  $psi.Environment.Clear()
  $psi.Environment['PATH'] = "$(Split-Path -Path $nodePath -Parent);$env:SystemRoot\System32"
  $psi.Environment['SystemRoot'] = $env:SystemRoot
  $psi.Environment['WINDIR'] = $env:WINDIR
  $psi.Environment['TEMP'] = $env:TEMP
  $psi.Environment['TMP'] = $env:TEMP
  $psi.Environment['NODE_ENV'] = 'test'
  $psi.Environment['DB_HOST'] = $hostAddress
  $psi.Environment['DB_PORT'] = $hostPort
  $psi.Environment['DB_DATABASE'] = $database
  $psi.Environment['DB_USER'] = $appRole
  $psi.Environment['DB_PASSWORD'] = $env:OP41_BILLING_TEST_DB_PASSWORD
  $psi.Environment['DB_SSL'] = 'false'
  $psi.Environment['OP41_BILLING_TEST_DB_PASSWORD'] = $env:OP41_BILLING_TEST_DB_PASSWORD
  $psi.Environment['OP41_BILLING_TEST_DB_PORT'] = $hostPort
  $psi.Environment['OP41_RUNNER_ID'] = $Runner
  $psi.Environment['OP41_READY_FILE'] = $ReadinessFile
  $psi.Environment['TS_NODE_PROJECT'] = Join-Path $backend 'tsconfig.json'
  $process = $null
  try {
    $process = [System.Diagnostics.Process]::Start($psi)
    $psi.Environment.Clear()
    # PaymentService may emit error.stack; drain both pipes directly to null.
    $outTask = $process.StandardOutput.BaseStream.CopyToAsync([System.IO.Stream]::Null)
    $errTask = $process.StandardError.BaseStream.CopyToAsync([System.IO.Stream]::Null)
    return [pscustomobject]@{ Process = $process; OutTask = $outTask; ErrTask = $errTask; Runner = $Runner; ReadinessFile = $ReadinessFile }
  } catch {
    if ($process -and -not $process.HasExited) { try { $process.Kill(); $process.WaitForExit() } catch { } }
    if ($process) { $process.Dispose() }
    throw 'Could not start isolated cron context.'
  }
}

function Stop-CronContext($Context) {
  if (-not $Context) { return }
  if (-not $Context.Process.HasExited) { try { $Context.Process.Kill() } catch { } }
  $Context.Process.WaitForExit()
  try { [void]$Context.OutTask.GetAwaiter().GetResult() } catch { }
  try { [void]$Context.ErrTask.GetAwaiter().GetResult() } catch { }
  $Context.Process.Dispose()
}

function Restore-CronCallerEnvironment([hashtable]$SavedEnvironment) {
  foreach ($name in $SavedEnvironment.Keys) {
    try {
      if ($SavedEnvironment[$name].Exists) { [Environment]::SetEnvironmentVariable($name, $SavedEnvironment[$name].Value, 'Process') }
      else {
        [Environment]::SetEnvironmentVariable($name, $null, 'Process')
        if (Test-Path -LiteralPath "Env:$name") { Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue }
      }
    } catch {
      Write-Output "ENVIRONMENT_RESTORE=FAILED;NAME=$name;VALUE=REDACTED"
    }
  }
}

function Test-CronDatabaseIdentity([string]$Identity) {
  # docker exec psql connects through the container's Unix socket, so
  # inet_server_port() is NULL and the query normalizes it to `local`.
  return $Identity -eq "$database|public|local"
}

function Assert-DatabaseIdentity {
  $identity = Invoke-DbRead "SELECT current_database()||'|'||current_schema()||'|'||coalesce(inet_server_port()::text,'local')"
  if (-not (Test-CronDatabaseIdentity $identity)) { throw 'Database identity/schema mismatch; no fixture work performed' }
  $counts = Invoke-DbRead "SELECT (SELECT count(*) FROM tenants)||'|'||(SELECT count(*) FROM subscriptions)||'|'||(SELECT count(*) FROM payment_configs WHERE enabled=true)"
  $parts = $counts.Split('|')
  if ($parts.Count -ne 3 -or $parts[1] -ne '0' -or $parts[2] -ne '0') { throw 'Test DB baseline has unexpected subscriptions or enabled gateway; no fixture work performed' }
  if ($Ephemeral) {
    $defaultTenantCount = Invoke-DbRead "SELECT count(*) FROM tenants WHERE slug='default'"
    if ($parts[0] -ne '1' -or $defaultTenantCount -ne '1') { throw 'The canonical db:install default tenant baseline is not intact; no fixture work performed' }
  } elseif ($parts[0] -ne '0') { throw 'Test DB is not empty of tenant data; no fixture work performed' }
  # Enabled synthetic configuration is never read or modified. The fixture has
  # gateway=NULL and externalSubscriptionId=NULL, so the service's missing-ref
  # branch prevents any gateway lookup or provider call.
  $role = docker exec $container psql -U postgres -d $database -v ON_ERROR_STOP=1 -Atqc "SELECT rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname='$appRole'"
  if ($LASTEXITCODE -ne 0 -or (($role -join '').Trim() -notin @('f|f','false|false'))) { throw 'Existing application role is absent or privileged; no fixture work performed' }
  $grants = Invoke-DbRead "SELECT has_database_privilege('$appRole','$database','CONNECT')||'|'||has_schema_privilege('$appRole','public','USAGE')||'|'||has_table_privilege('$appRole','tenants','SELECT')||'|'||has_table_privilege('$appRole','subscriptions','SELECT,UPDATE')||'|'||has_table_privilege('$appRole','tenant_timeline_events','INSERT,SELECT')"
  if ($grants -notin @('t|t|t|t|t','true|true|true|true|true')) { throw 'Existing non-privileged app role lacks required fixture/service grants; no role changes are permitted' }
  $ids = "SELECT (SELECT count(*) FROM tenants WHERE id IN ('$($fixtureTenants[0].Id)','$($fixtureTenants[1].Id)'))||'|'||(SELECT count(*) FROM subscriptions WHERE id IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])'))"
  if ((Invoke-DbRead $ids) -ne '0|0') { throw 'Fixed fixture IDs already exist; manual reconciliation is required' }
  $slugConflicts = Invoke-DbRead "SELECT count(*) FROM tenants WHERE slug IN ('$($fixtureTenants[0].Slug)','$($fixtureTenants[1].Slug)')"
  if ($slugConflicts -ne '0') { throw 'A fixed synthetic fixture slug already exists; no rows were modified' }
  $relatedRows = Invoke-DbRead "SELECT (SELECT count(*) FROM tenant_timeline_events WHERE tenant_id IN ('$($fixtureTenants[0].Id)','$($fixtureTenants[1].Id)'))||'|'||(SELECT count(*) FROM payment_transactions WHERE to_jsonb(payment_transactions)->>'subscriptionId' IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])'))"
  if ($relatedRows -ne '0|0') { throw 'Fixed fixture IDs have existing related rows; no rows were modified' }
}

if (-not $Run) {
  Write-Output 'REVIEW_ONLY: pass -Run only after coordinator review; this script was not executed.'
  return
}

if (-not $env:OP41_BILLING_TEST_DB_PASSWORD) { throw 'Set OP41_BILLING_TEST_DB_PASSWORD locally; its value is never printed or persisted.' }
if (-not (Test-Path -LiteralPath $runtimeContext) -or -not (Test-Path -LiteralPath (Join-Path $backend 'node_modules/ts-node/register/index.js'))) {
  throw 'Runtime helper or exact worktree dependencies are unavailable.'
}
$head = (git -c "safe.directory=$worktreeSafe" -C $worktree rev-parse HEAD).Trim()
$status = git -c "safe.directory=$worktreeSafe" -C $worktree status --porcelain
if ($head -ne $expectedCommit -or $status) { throw 'Billing source provenance is not the reviewed clean commit e0dcf1f2.' }
$actualImage = docker inspect $container --format '{{.Image}}'
if ($LASTEXITCODE -ne 0 -or (($actualImage -join '').Trim() -ne $containerImage)) { throw 'Container image identity does not match the allowlist.' }
$actualState = docker inspect $container --format '{{.State.Status}}'
if ($LASTEXITCODE -ne 0 -or (($actualState -join '').Trim() -ne 'running')) { throw 'Allowlisted PostgreSQL container is not running.' }
$portJson = docker inspect $container --format '{{json .NetworkSettings.Ports}}'
if ($LASTEXITCODE -ne 0) { throw 'Could not verify the container port binding.' }
$portMap = ($portJson -join '') | ConvertFrom-Json
$boundPorts = @($portMap.'5432/tcp')
$allBoundPorts = @($portMap.PSObject.Properties | ForEach-Object { @($_.Value) | Where-Object { $_ } })
if ($boundPorts.Count -ne 1 -or $boundPorts[0].HostIp -ne $hostAddress -or $boundPorts[0].HostPort -ne $hostPort -or $allBoundPorts.Count -ne 1) {
  throw "PostgreSQL must have exactly one published port, bound to $($hostAddress):$hostPort."
}
Assert-DatabaseIdentity

$hadEnv = @{}
foreach ($name in @('NODE_ENV','DB_HOST','DB_PORT','DB_DATABASE','DB_USER','DB_PASSWORD','DB_SSL','FRONTEND_URL','OP41_BILLING_TEST_DB_PASSWORD','OP41_BILLING_TEST_DB_PORT','OP41_RUNNER_ID')) {
  $item = Get-Item -Path "Env:$name" -ErrorAction SilentlyContinue
  $hadEnv[$name] = if ($item) { @{ Exists = $true; Value = $item.Value } } else { @{ Exists = $false; Value = $null } }
}
$procs = @()
$readinessFiles = @()
$readinessDirCreated = $false
$seeded = $false
try {
  New-Item -ItemType Directory -Path $readinessDir | Out-Null
  $readinessDirCreated = $true
  $env:NODE_ENV = 'test'
  $env:DB_HOST = $hostAddress
  $env:DB_PORT = $hostPort
  $env:DB_DATABASE = $database
  $env:DB_USER = $appRole
  $env:DB_PASSWORD = $env:OP41_BILLING_TEST_DB_PASSWORD
  $env:OP41_BILLING_TEST_DB_PORT = $hostPort
  $env:DB_SSL = 'false'
  $env:FRONTEND_URL = 'http://127.0.0.1:3012'
  $seedSql = @"
BEGIN;
INSERT INTO tenants (id,nome,slug,status,plano,lifecycle_type,billing_enabled,created_at,updated_at)
VALUES
 ('$($fixtureTenants[0].Id)','$($fixtureTenants[0].Name)','$($fixtureTenants[0].Slug)','ATIVO','BASIC','NORMAL',true,now(),now()),
 ('$($fixtureTenants[1].Id)','$($fixtureTenants[1].Name)','$($fixtureTenants[1].Slug)','ATIVO','BASIC','NORMAL',true,now(),now());
INSERT INTO subscriptions (id,"tenantId",plano,status,"billingCycle",gateway,price,"externalSubscriptionId","currentPeriodStart","currentPeriodEnd",metadata)
VALUES
 ('$($fixtureSubscriptions[0])','$($fixtureTenants[0].Id)','BASIC','active','monthly',NULL,0,NULL,now(),now()+interval '30 days',jsonb_build_object('cancellation',jsonb_build_object('status','pending','requestedAt',now()::text,'attemptCount',0,'nextAttemptAt',(now()-interval '1 minute')::text,'leaseUntil',NULL))),
 ('$($fixtureSubscriptions[1])','$($fixtureTenants[1].Id)','BASIC','active','monthly',NULL,0,NULL,now(),now()+interval '30 days',jsonb_build_object('cancellation',jsonb_build_object('status','pending','requestedAt',now()::text,'attemptCount',0,'nextAttemptAt',(now()-interval '1 minute')::text,'leaseUntil',NULL)));
COMMIT;
"@
  $seeded = $true
  Invoke-DbFixtureSql $seedSql | Out-Null

  $expectedPairs = Invoke-DbRead "SELECT count(*) FROM subscriptions s WHERE (id='$($fixtureSubscriptions[0])' AND to_jsonb(s)->>'tenantId'='$($fixtureTenants[0].Id)' AND gateway IS NULL AND to_jsonb(s)->>'externalSubscriptionId' IS NULL) OR (id='$($fixtureSubscriptions[1])' AND to_jsonb(s)->>'tenantId'='$($fixtureTenants[1].Id)' AND gateway IS NULL AND to_jsonb(s)->>'externalSubscriptionId' IS NULL)"
  if ($expectedPairs -ne '2') { throw 'Fixture tenant mapping or provider-isolation assertion failed.' }

  $readyFileA = Join-Path $readinessDir 'parallel-a.ready.json'
  $readyFileB = Join-Path $readinessDir 'parallel-b.ready.json'
  if ((Test-Path -LiteralPath $readyFileA) -or (Test-Path -LiteralPath $readyFileB)) { throw 'A generated readiness path already exists.' }
  $readinessFiles += @($readyFileA,$readyFileB)
  $procs += Start-CronContext 'parallel-a' $readyFileA
  $procs += Start-CronContext 'parallel-b' $readyFileB
  $readyDeadline = (Get-Date).AddSeconds(45)
  do {
    $readyJsonA = Get-CronReadiness $readyFileA
    $readyJsonB = Get-CronReadiness $readyFileB
    $readyA = $null -ne $readyJsonA
    $readyB = $null -ne $readyJsonB
    if (@($procs | Where-Object { $_.Process.HasExited }).Count -gt 0) { throw 'A cron context exited before readiness.' }
    if ((Get-Date) -gt $readyDeadline) { break }
    if (-not ($readyA -and $readyB)) { Start-Sleep -Seconds 2 }
  } until ($readyA -and $readyB)
  if (-not ($readyA -and $readyB)) { throw 'Both cron contexts did not become ready.' }
  if ($readyJsonA.job -ne 'billing-cancellation-retry' -or $readyJsonB.job -ne 'billing-cancellation-retry' -or $readyJsonA.nextTick -ne $readyJsonB.nextTick) { throw 'The two contexts are not aligned on the same production cron tick.' }

  $deadline = (Get-Date).AddMinutes(6)
  $firstResult = $null
  while ((Get-Date) -lt $deadline) {
    $firstResult = Invoke-DbRead "SELECT count(*)||'|'||coalesce(min((metadata->'cancellation'->>'attemptCount')::int),0)||'|'||coalesce(max((metadata->'cancellation'->>'attemptCount')::int),0)||'|'||count(*) FILTER (WHERE metadata->'cancellation'->>'lastError'='provider_subscription_reference_missing')||'|'||count(*) FILTER (WHERE status='active' AND metadata->'cancellation'->>'leaseUntil' IS NULL)||'|'||count(*) FILTER (WHERE (id='$($fixtureSubscriptions[0])' AND to_jsonb(s)->>'tenantId'='$($fixtureTenants[0].Id)') OR (id='$($fixtureSubscriptions[1])' AND to_jsonb(s)->>'tenantId'='$($fixtureTenants[1].Id)')) FROM subscriptions s WHERE id IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])')"
    if ($firstResult -eq '2|1|1|2|2|2') { break }
    if ($procs.Count -gt 0 -and @($procs | Where-Object { $_.Process.HasExited }).Count -gt 0) { throw 'Scheduler process exited before automatic retry persisted.' }
    Start-Sleep -Seconds 5
  }
  if ($firstResult -ne '2|1|1|2|2|2') { throw 'Natural five-minute cron tick did not persist one retry per tenant before timeout.' }
  $futureRetryCount = Invoke-DbRead "SELECT count(*) FROM subscriptions WHERE id IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])') AND (metadata->'cancellation'->>'nextAttemptAt')::timestamptz > now()"
  if ($futureRetryCount -ne '2') { throw 'First retry did not persist its next backoff time.' }
  $paymentTransactionCount = Invoke-DbRead "SELECT count(*) FROM payment_transactions WHERE to_jsonb(payment_transactions)->>'subscriptionId' IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])')"
  if ($paymentTransactionCount -ne '0') { throw 'Unexpected payment transaction in cancellation-only cron test.' }

  foreach ($proc in $procs) { Stop-CronContext $proc }
  $procs = @()
  foreach ($file in @($readyFileA,$readyFileB)) { if ($file -and (Test-Path -LiteralPath $file)) { Remove-Item -LiteralPath $file -Force } }
  $dueSql = "UPDATE subscriptions SET metadata=jsonb_set(jsonb_set(metadata,'{cancellation,nextAttemptAt}',to_jsonb((now()-interval '1 minute')::text)),'{cancellation,leaseUntil}','null'::jsonb) WHERE id IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])') AND (metadata->'cancellation'->>'attemptCount')='1'"
  Invoke-DbFixtureSql $dueSql | Out-Null
  $dueCount = Invoke-DbRead "SELECT count(*) FROM subscriptions WHERE id IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])') AND (metadata->'cancellation'->>'attemptCount')='1' AND metadata->'cancellation'->>'leaseUntil' IS NULL"
  if ($dueCount -ne '2') { throw 'Could not safely make only the fixed fixture retries due for restart proof.' }

  $restartReadyFile = Join-Path $readinessDir 'restart.ready.json'
  if (Test-Path -LiteralPath $restartReadyFile) { throw 'The generated restart readiness path already exists.' }
  $readinessFiles += $restartReadyFile
  $proc = Start-CronContext 'restart' $restartReadyFile
  $procs += $proc
  $restartReady = $null
  $readyDeadline = (Get-Date).AddSeconds(45)
  do {
    $restartReady = Get-CronReadiness $restartReadyFile
    if ($proc.Process.HasExited -and -not $restartReady) { throw 'Restart scheduler exited before safe readiness.' }
    if ((Get-Date) -gt $readyDeadline) { break }
    if (-not $restartReady) { Start-Sleep -Seconds 1 }
  } until ($restartReady)
  if (-not $restartReady -or $restartReady.job -ne 'billing-cancellation-retry') { throw 'Restarted scheduler did not register the expected cron job.' }
  $deadline = (Get-Date).AddMinutes(6)
  $restartResult = $null
  while ((Get-Date) -lt $deadline) {
    $restartResult = Invoke-DbRead "SELECT count(*)||'|'||coalesce(min((metadata->'cancellation'->>'attemptCount')::int),0)||'|'||coalesce(max((metadata->'cancellation'->>'attemptCount')::int),0)||'|'||count(*) FILTER (WHERE metadata->'cancellation'->>'lastError'='provider_subscription_reference_missing')||'|'||count(*) FILTER (WHERE status='active' AND metadata->'cancellation'->>'leaseUntil' IS NULL)||'|'||count(*) FILTER (WHERE (id='$($fixtureSubscriptions[0])' AND to_jsonb(s)->>'tenantId'='$($fixtureTenants[0].Id)') OR (id='$($fixtureSubscriptions[1])' AND to_jsonb(s)->>'tenantId'='$($fixtureTenants[1].Id)')) FROM subscriptions s WHERE id IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])')"
    if ($restartResult -eq '2|2|2|2|2|2') { break }
    if ($proc.Process.HasExited) { throw 'Restarted scheduler process exited before automatic retry persisted.' }
    Start-Sleep -Seconds 5
  }
  if ($restartResult -ne '2|2|2|2|2|2') { throw 'Restart did not recover both persisted retries by a natural cron tick.' }
  $futureRetryAfterRestart = Invoke-DbRead "SELECT count(*) FROM subscriptions WHERE id IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])') AND (metadata->'cancellation'->>'nextAttemptAt')::timestamptz > now()"
  if ($futureRetryAfterRestart -ne '2') { throw 'Restarted retry did not persist its next backoff time.' }
  $paymentTransactionCount = Invoke-DbRead "SELECT count(*) FROM payment_transactions WHERE to_jsonb(payment_transactions)->>'subscriptionId' IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])')"
  if ($paymentTransactionCount -ne '0') { throw 'Unexpected payment transaction after restarted cancellation retry.' }
  Write-Output "AUTOMATIC_CRON_AND_RESTART=PASS;DATABASE=$database;FIXTURES=2;PROVIDER_PATH=blocked_by_null_external_reference;FINAL=$restartResult;FIRST_NEXT_TICK=$($readyJsonA.nextTick);RESTART_NEXT_TICK=$($restartReady.nextTick)"
} finally {
  try {
    foreach ($proc in $procs) { try { Stop-CronContext $proc } catch { } }
    foreach ($file in $readinessFiles) { if (Test-Path -LiteralPath $file) { try { Remove-Item -LiteralPath $file -Force -ErrorAction Stop } catch { } } }
    if ($readinessDirCreated -and (Test-Path -LiteralPath $readinessDir)) { try { Remove-Item -LiteralPath $readinessDir -ErrorAction Stop } catch { } }
    if ($seeded) {
      # Narrow cleanup by the immutable fixture UUIDs only; never truncate/drop schema.
      $cleanupSql = @"
BEGIN;
DELETE FROM tenant_timeline_events WHERE tenant_id IN ('$($fixtureTenants[0].Id)','$($fixtureTenants[1].Id)');
DELETE FROM payment_transactions WHERE "subscriptionId" IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])');
DELETE FROM subscriptions WHERE id IN ('$($fixtureSubscriptions[0])','$($fixtureSubscriptions[1])');
DELETE FROM tenants WHERE id IN ('$($fixtureTenants[0].Id)','$($fixtureTenants[1].Id)') AND slug IN ('$($fixtureTenants[0].Slug)','$($fixtureTenants[1].Slug)');
COMMIT;
"@
      try { Invoke-DbFixtureSql $cleanupSql | Out-Null }
      catch { throw 'Synthetic fixture cleanup failed; only the fixed fixture UUIDs may require reconciliation.' }
    }
  } finally {
    # Always restore the caller environment, even if process or DB cleanup fails.
    Restore-CronCallerEnvironment $hadEnv
  }
}

