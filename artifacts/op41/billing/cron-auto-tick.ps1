$ErrorActionPreference = 'Stop'

# Op40 test only. Uses the already-created isolated clone and leaves source DBs intact.
$pgContainer = 'pubsystem-op36-billing-pg'
$db = 'pubsystem_op41_cronrun_20261204_a'
$role = 'op41_cron_app'
$tenantA = '3996cc04-03df-45bf-8c66-6cbbdf5bb3ad'
$tenantB = '5099585c-2300-41be-8688-25a1e85dcb68'
$subscriptionA = '07197cf4-7b41-43d6-8e4f-fb0ec153f583'
$subscriptionB = '6e171ff9-e08a-4a50-a4c6-7d8a45cc40d8'
$backend = Join-Path (Get-Location).Path '.worktrees/op34-billing-confirmation/backend'
$outDir = Join-Path (Get-Location).Path 'artifacts/op41/billing'
$outLog = Join-Path $outDir 'scheduler-a.stdout.log'
$errLog = Join-Path $outDir 'scheduler-a.stderr.log'
$outLog2 = Join-Path $outDir 'scheduler-b.stdout.log'
$errLog2 = Join-Path $outDir 'scheduler-b.stderr.log'

function Invoke-Psql([string]$Database, [string]$Sql) {
  $result = docker exec -u postgres $pgContainer psql -h 127.0.0.1 -d $Database -v ON_ERROR_STOP=1 -Atqc $Sql
  if ($LASTEXITCODE -ne 0) { throw "psql failed (db=$Database, exit=$LASTEXITCODE)" }
  return ($result -join "`n").Trim()
}

$identity = Invoke-Psql $db "SELECT current_database()||'|'||current_schema()||'|'||inet_server_addr()||'|'||inet_server_port()||'|'||(SELECT count(*)::text FROM migrations)"
if ($identity -ne "$db|public|127.0.0.1/32|5432|53") { throw 'Unexpected synthetic DB identity/schema/migration count' }
$sourceConnections = Invoke-Psql 'postgres' "SELECT count(*) FROM pg_stat_activity WHERE datname IN ('pubsystem_billing_op36','pubsystem_op38_billing')"
if ($sourceConnections -ne '0') { throw 'Source DB has active connections; aborting clone work' }
$op40Connections = Invoke-Psql 'postgres' "SELECT count(*) FROM pg_stat_activity WHERE datname='$db'"
if ($op40Connections -ne '0') { throw 'Op40 clone has active connections; aborting fixture reset' }
$enabledGateways = Invoke-Psql $db 'SELECT count(*) FROM payment_configs WHERE enabled=true'
if ($enabledGateways -ne '0') { throw 'Expected zero provider gateways; refuse external requests' }

$appPassword = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
$existingRole = Invoke-Psql 'postgres' "SELECT count(*) FROM pg_roles WHERE rolname='$role'"
if ($existingRole -eq '0') {
  $roleSql = "CREATE ROLE $role LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$appPassword';"
} else {
  $existingFlags = Invoke-Psql 'postgres' "SELECT rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname='$role'"
  if ($existingFlags -notin @('f|f','false|false')) { throw 'Existing synthetic app role has unsafe flags' }
  $roleSql = "ALTER ROLE $role LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$appPassword';"
}
$roleSql | docker exec -i -u postgres $pgContainer psql -d postgres -v ON_ERROR_STOP=1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Synthetic app role setup failed' }
$grantSql = @"
GRANT CONNECT ON DATABASE $db TO $role;
GRANT USAGE ON SCHEMA public TO $role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO $role;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO $role;
"@
$grantSql | docker exec -i -u postgres $pgContainer psql -d $db -v ON_ERROR_STOP=1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Synthetic app role grants failed' }
$roleFlags = Invoke-Psql 'postgres' "SELECT rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname='$role'"
if ($roleFlags -notin @('f|f','false|false')) { throw 'Application role is not NOSUPERUSER/NOBYPASSRLS' }

$seedSql = @"
UPDATE subscriptions
SET gateway='mercado_pago', "externalSubscriptionId"='op40-synthetic-provider-reference-a',
    "currentPeriodEnd"=now()+interval '30 days',
    metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('cancellation',jsonb_build_object('status','pending','requestedAt',now()::text,'attemptCount',0,'nextAttemptAt',(now()-interval '1 minute')::text,'leaseUntil',NULL))
WHERE id='$subscriptionA' AND "tenantId"='$tenantA' AND status='active';
INSERT INTO subscriptions (id,"tenantId",plano,status,"billingCycle",gateway,price,"externalSubscriptionId","currentPeriodStart","currentPeriodEnd",metadata)
SELECT '$subscriptionB','$tenantB',plano,'active','monthly','mercado_pago',price,'op40-synthetic-provider-reference-b',now(),now()+interval '30 days',
       jsonb_build_object('cancellation',jsonb_build_object('status','pending','requestedAt',now()::text,'attemptCount',0,'nextAttemptAt',(now()-interval '1 minute')::text,'leaseUntil',NULL))
FROM subscriptions WHERE id='$subscriptionA' AND "tenantId"='$tenantA'
ON CONFLICT (id) DO NOTHING;
"@
$seedSql | docker exec -i -u postgres $pgContainer psql -d $db -v ON_ERROR_STOP=1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Synthetic A/B due-retry fixture seed failed' }
$before = Invoke-Psql $db "SELECT id||'|'||(to_jsonb(s)->>'tenantId')||'|'||(metadata->'cancellation'->>'attemptCount')||'|'||(metadata->'cancellation'->>'nextAttemptAt')||'|'||coalesce(metadata->'cancellation'->>'leaseUntil','null') FROM subscriptions s WHERE id IN ('$subscriptionA','$subscriptionB') ORDER BY id"
if (($before -split "`n").Count -ne 2) { throw 'A/B retry fixture count mismatch' }

$env:NODE_ENV = 'test'
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '55456'
$env:DB_DATABASE = $db
$env:DB_USER = $role
$env:DB_PASSWORD = $appPassword
$env:DB_SSL = 'false'
$env:DEFAULT_TENANT_ID = $tenantA
$env:TENANT_SECURITY_MODE = 'hybrid'
$env:RLS_ENABLED = 'true'
$env:RLS_DRY_RUN = 'false'
$env:REDIS_HOST = '127.0.0.1'
$env:REDIS_PORT = '56393'
$env:JWT_SECRET = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
$env:PUBLIC_COMANDA_TOKEN_SECRET = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
$env:LOG_DIR = Join-Path $outDir 'runtime-logs'
New-Item -ItemType Directory -Force -Path $env:LOG_DIR | Out-Null
# AppModule requires a valid CORS origin even for a non-HTTP scheduler context.
$hadFrontendUrl = Test-Path Env:FRONTEND_URL
$previousFrontendUrl = $env:FRONTEND_URL
$env:FRONTEND_URL = 'http://127.0.0.1:3000'
$nodeScriptPath = Join-Path (Get-Location).Path 'artifacts/op40/billing/cron-context.js'

$p1 = $null
$p2 = $null
$p3 = $null
try {
  Push-Location $backend
  try {
    $p1 = Start-Process -FilePath 'node.exe' -ArgumentList @($nodeScriptPath) -WorkingDirectory $backend -WindowStyle Hidden -PassThru -RedirectStandardOutput $outLog -RedirectStandardError $errLog
    $p2 = Start-Process -FilePath 'node.exe' -ArgumentList @($nodeScriptPath) -WorkingDirectory $backend -WindowStyle Hidden -PassThru -RedirectStandardOutput $outLog2 -RedirectStandardError $errLog2
  } finally { Pop-Location }

  $readyDeadline = (Get-Date).AddSeconds(120)
  do {
    Start-Sleep -Seconds 2
    $readyA = (Test-Path $outLog) -and (Select-String -Path $outLog -Pattern '"ready":true' -Quiet)
    $readyB = (Test-Path $outLog2) -and (Select-String -Path $outLog2 -Pattern '"ready":true' -Quiet)
    if (($p1.HasExited -and -not $readyA) -or ($p2.HasExited -and -not $readyB)) { throw 'Nest scheduler context exited before ready' }
  } until (($readyA -and $readyB) -or (Get-Date) -gt $readyDeadline)
  if (-not ($readyA -and $readyB)) { throw 'Both scheduler contexts did not become ready' }
  $startLineA = Select-String -Path $outLog -Pattern '"ready":true' | Select-Object -First 1 -ExpandProperty Line
  $startLineB = Select-String -Path $outLog2 -Pattern '"ready":true' | Select-Object -First 1 -ExpandProperty Line
  Write-Output "DATABASE=$db;SCHEMA=public;HOST=127.0.0.1;PORT=55456;ROLE=$role;ROLE_FLAGS=$roleFlags;MIGRATIONS=53;ENABLED_GATEWAYS=0"
  Write-Output "SCHEDULER_A=$startLineA"
  Write-Output "SCHEDULER_B=$startLineB"
  Write-Output "BEFORE=$before"

  $deadline = (Get-Date).AddMinutes(7)
  $after = ''
  do {
    Start-Sleep -Seconds 10
    $after = Invoke-Psql $db "SELECT id||'|'||(to_jsonb(s)->>'tenantId')||'|'||status||'|'||(metadata->'cancellation'->>'status')||'|'||(metadata->'cancellation'->>'attemptCount')||'|'||coalesce(metadata->'cancellation'->>'leaseUntil','null')||'|'||(metadata->'cancellation'->>'lastError') FROM subscriptions s WHERE id IN ('$subscriptionA','$subscriptionB') ORDER BY id"
    $rows = $after -split "`n"
    $changed = $rows.Count -eq 2 -and @($rows | Where-Object { $_ -match '\|pending\|1\|null\|provider_unavailable$' }).Count -eq 2
    if ((Get-Date) -gt $deadline) { break }
  } until ($changed)
  Write-Output "AUTO_TICK_PERSISTED=$changed;AFTER=$after"
  if (-not $changed) { throw 'Automatic scheduler tick did not persist a single retry for each tenant within seven minutes' }

  foreach ($proc in @($p1,$p2)) {
    if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  }
  $dueAgain = Invoke-Psql $db "UPDATE subscriptions SET metadata=jsonb_set(jsonb_set(metadata,'{cancellation,nextAttemptAt}',to_jsonb((now()-interval '1 minute')::text)),'{cancellation,leaseUntil}','null'::jsonb) WHERE id IN ('$subscriptionA','$subscriptionB') AND (metadata->'cancellation'->>'attemptCount')='1'; SELECT count(*) FROM subscriptions WHERE id IN ('$subscriptionA','$subscriptionB') AND (metadata->'cancellation'->>'attemptCount')='1' AND metadata->'cancellation'->>'leaseUntil' IS NULL"
  if ($dueAgain -notmatch '2$') { throw 'Retry state was not persisted for both tenants before restart' }

  $restartOut = Join-Path $outDir 'scheduler-after-restart.stdout.log'
  $restartErr = Join-Path $outDir 'scheduler-after-restart.stderr.log'
  $p3 = Start-Process -FilePath 'node.exe' -ArgumentList @($nodeScriptPath) -WorkingDirectory $backend -WindowStyle Hidden -PassThru -RedirectStandardOutput $restartOut -RedirectStandardError $restartErr
  $restartReadyDeadline = (Get-Date).AddSeconds(120)
  do {
    Start-Sleep -Seconds 2
    $restartReady = (Test-Path $restartOut) -and (Select-String -Path $restartOut -Pattern '"ready":true' -Quiet)
    if ($p3.HasExited -and -not $restartReady) { throw 'Restarted Nest scheduler context exited before ready' }
  } until ($restartReady -or (Get-Date) -gt $restartReadyDeadline)
  if (-not $restartReady) { throw 'Restarted scheduler context did not become ready' }
  $restartReadyLine = Select-String -Path $restartOut -Pattern '"ready":true' | Select-Object -First 1 -ExpandProperty Line
  Write-Output "SCHEDULER_AFTER_RESTART=$restartReadyLine"

  $restartDeadline = (Get-Date).AddMinutes(7)
  $afterRestart = ''
  do {
    Start-Sleep -Seconds 10
    $afterRestart = Invoke-Psql $db "SELECT id||'|'||(to_jsonb(s)->>'tenantId')||'|'||status||'|'||(metadata->'cancellation'->>'status')||'|'||(metadata->'cancellation'->>'attemptCount')||'|'||coalesce(metadata->'cancellation'->>'leaseUntil','null')||'|'||(metadata->'cancellation'->>'lastError') FROM subscriptions s WHERE id IN ('$subscriptionA','$subscriptionB') ORDER BY id"
    $restartRows = $afterRestart -split "`n"
    $recovered = $restartRows.Count -eq 2 -and @($restartRows | Where-Object { $_ -match '\|pending\|2\|null\|provider_unavailable$' }).Count -eq 2
    if ((Get-Date) -gt $restartDeadline) { break }
  } until ($recovered)
  Write-Output "RESTART_RECOVERY_AUTO_TICK=$recovered;AFTER=$afterRestart"
  if (-not $recovered) { throw 'Restarted automatic scheduler did not persist the retry for both tenants within seven minutes' }
}
finally {
  foreach ($proc in @($p1,$p2,$p3)) {
    if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  }
  Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:JWT_SECRET -ErrorAction SilentlyContinue
  Remove-Item Env:PUBLIC_COMANDA_TOKEN_SECRET -ErrorAction SilentlyContinue
  if ($hadFrontendUrl) {
    $env:FRONTEND_URL = $previousFrontendUrl
  } else {
    Remove-Item Env:FRONTEND_URL -ErrorAction SilentlyContinue
  }
}
