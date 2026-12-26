param(
  [string]$Candidate,
  [string]$Port = '55709'
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
if (-not $Candidate) { $Candidate = Join-Path $root '.worktrees/op41-integrated-candidate-d894' }
$candidatePath = (Resolve-Path -LiteralPath $Candidate).Path
$safeCandidate = $candidatePath.Replace('\','/')
$backend = Join-Path $candidatePath 'backend'
$dependencyModules = Join-Path $backend 'node_modules'
$db = 'op41_restore_expand_exact_test'
$runId = [guid]::NewGuid().ToString('N')
$container = "pubsystem-op41-billing-d211c307-$($runId.Substring(0,8))"
$image = 'postgres:17-alpine'
$hostAddress = '127.0.0.1'
$expectedHead = 'd211c307f32ee8c50c7cadd72690b9e7099e01f0'
$migrationRole = 'op41_c01_migrator'
$appRole = 'op41_c01_app'
$observerRole = 'op41_c01_observer'
$secretPath = Join-Path $env:TEMP ("op41-c01-pg-admin-" + [guid]::NewGuid().ToString('N') + '.secret')
$secretDir = Split-Path -Parent $secretPath
$createdContainer = $false
$createdSecret = $false

function Set-SecretAcl([string]$Path, [string]$Value) {
  [IO.File]::WriteAllText($Path, $Value, [Text.UTF8Encoding]::new($false))
  $acl = Get-Acl -LiteralPath $Path
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($sid in @([Security.Principal.WindowsIdentity]::GetCurrent().User,
      [Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) {
    $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid,
      [Security.AccessControl.FileSystemRights]::FullControl,
      [Security.AccessControl.AccessControlType]::Allow)
    [void]$acl.AddAccessRule($rule)
  }
  Set-Acl -LiteralPath $Path -AclObject $acl
}

function Invoke-BootstrapSql([string]$Sql, [string]$Purpose) {
  $output = @($Sql | docker exec -i $container psql -U postgres -d $db -X -qAt -v ON_ERROR_STOP=1 2>&1)
  if ($LASTEXITCODE -ne 0) {
    $text = $output -join "`n"
    $state = 'NONE'
    if ($text -match '(?i)ERROR:\s+([0-9A-Z]{5}):') { $state = $Matches[1] }
    $kind = 'UNCLASSIFIED'
    if ($text -match '(?i)relation "(?:public\.)?(?<relation>[a-z_]+)" does not exist') { $kind = "MISSING_RELATION:$($Matches.relation)" }
    foreach ($candidate in @('already exists','does not exist','permission denied','syntax error','no password supplied')) {
      if ($kind -eq 'UNCLASSIFIED' -and $text -match [regex]::Escape($candidate)) { $kind = $candidate.ToUpperInvariant().Replace(' ','_'); break }
    }
    throw "$Purpose failed in the isolated synthetic database (sqlstate=$state; kind=$kind; raw SQL/output suppressed)."
  }
}

function Invoke-MaskedChild([string]$Node, [string]$Cwd, [string[]]$ChildArguments, [hashtable]$Environment, [string]$Purpose) {
  $start = [Diagnostics.ProcessStartInfo]::new()
  $start.FileName = $Node
  $start.WorkingDirectory = $Cwd
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $start.RedirectStandardOutput = $true
  $start.RedirectStandardError = $true
  foreach ($arg in $ChildArguments) { [void]$start.ArgumentList.Add($arg) }
  $start.Environment.Clear()
  foreach ($key in $Environment.Keys) { $start.Environment[$key] = [string]$Environment[$key] }
  $process = [Diagnostics.Process]::Start($start)
  try {
    $outTask = $process.StandardOutput.ReadToEndAsync()
    $errTask = $process.StandardError.ReadToEndAsync()
    if (-not $process.WaitForExit(900000)) { $process.Kill($true); throw "$Purpose exceeded its 15 minute limit; raw output suppressed." }
    $stdout = $outTask.GetAwaiter().GetResult()
    $stderr = $errTask.GetAwaiter().GetResult()
    if ($process.ExitCode -ne 0) {
      $combined = "$stdout`n$stderr"
      $codes = @([regex]::Matches($combined, '(?<![A-Z0-9])TS\d{4}(?!\d)') | ForEach-Object { $_.Value } | Sort-Object -Unique)
      $sqlStates = @([regex]::Matches($combined, '(?i)(?:SQLSTATE\s*[:=]?\s*|code:\s*[\x22''])([A-Z0-9]{5})') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
      $safeCombined = $combined
      foreach ($value in $Environment.Values) {
        $sensitiveText = [string]$value
        if ($sensitiveText.Length -ge 4) { $safeCombined = $safeCombined.Replace($sensitiveText, '[redacted]') }
      }
      $kind = 'UNCLASSIFIED'
      foreach ($pattern in @(
          @{ Pattern = 'Cannot find module|Cannot find package'; Name = 'DEPENDENCY_RESOLUTION' },
          @{ Pattern = 'password authentication failed|no password supplied'; Name = 'DATABASE_AUTH' },
          @{ Pattern = 'ECONNREFUSED|Connection terminated unexpectedly'; Name = 'DATABASE_CONNECTION' },
          @{ Pattern = 'DB_BOOTSTRAP_CONFIRM'; Name = 'BOOTSTRAP_CONFIRMATION' },
          @{ Pattern = 'Baseline versionado ausente|Hash do baseline'; Name = 'BASELINE_FILE_OR_HASH' },
          @{ Pattern = 'permission denied'; Name = 'DATABASE_PERMISSION' },
          @{ Pattern = 'relation .* does not exist'; Name = 'MISSING_RELATION' }
        )) {
        if ($combined -match $pattern.Pattern) { $kind = $pattern.Name; break }
      }
      $errorClass = 'NONE'
      if ($safeCombined -match '(?im)^\s*(?<class>[A-Za-z_$][A-Za-z0-9_$.]{0,79}(?:Error|Exception)):\s*') { $errorClass = $Matches.class }
      $firstFrame = 'NONE'
      if ($safeCombined -match '(?<file>[A-Za-z0-9_.-]+\.(?:ts|js)):(?<line>\d+):\d+') { $firstFrame = "$($Matches.file):$($Matches.line)" }
      $safeCombined = $null
      throw "$Purpose failed (exit=$($process.ExitCode); kind=$kind; errorClass=$errorClass; frame=$firstFrame; TS=$($codes -join ','); SQLSTATE=$($sqlStates -join ','); raw output suppressed)."
    }
    return "$stdout`n$stderr"
  } finally {
    $start.Environment.Clear()
    $process.Dispose()
  }
}

try {
  $head = (git -c "safe.directory=$safeCandidate" -C $candidatePath rev-parse HEAD).Trim()
  $status = @(git -c "safe.directory=$safeCandidate" -C $candidatePath status --porcelain)
  if ($head -ne $expectedHead -or $status.Count -ne 0) { throw 'Candidate SHA/status changed; no test runtime was created.' }
  if (-not (Test-Path -LiteralPath (Join-Path $dependencyModules 'jest/bin/jest.js')) -or -not (Test-Path -LiteralPath (Join-Path $dependencyModules 'ts-node/dist/bin.js'))) { throw 'Operational checkout dependency tree is unavailable.' }
  $imageId = (docker image inspect $image --format '{{.Id}}').Trim()
  if ($LASTEXITCODE -ne 0 -or -not $imageId) { throw 'Local PostgreSQL 17 image is unavailable.' }
  if (@(docker ps -a --filter "name=^/$container$" --format '{{.Names}}').Count -ne 0) { throw 'Target synthetic container name already exists.' }
  if (@(Get-NetTCPConnection -LocalPort ([int]$Port) -State Listen -ErrorAction SilentlyContinue).Count -ne 0) { throw 'Target loopback port is occupied.' }
  if ((docker info --format '{{.MemTotal}}').Trim() -as [long] -lt 4294967296) { throw 'Docker memory preflight is below 4 GiB.' }

  $adminPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $migrationPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $appPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $observerPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  Set-SecretAcl $secretPath $adminPassword
  $createdSecret = $true
  $mount = "type=bind,source=$secretPath,target=/run/secrets/pgpass,readonly"
  $id = docker run -d --name $container --label 'op41.scope=integrated-d211c307-billing-synthetic' --publish "${hostAddress}:${Port}:5432" --mount $mount --tmpfs '/var/lib/postgresql/data:rw,size=1024m' --tmpfs '/var/run/postgresql:rw,size=16m' -e 'POSTGRES_USER=postgres' -e 'POSTGRES_PASSWORD_FILE=/run/secrets/pgpass' -e "POSTGRES_DB=$db" -e 'PGDATA=/var/lib/postgresql/data/pgdata' $imageId
  if ($LASTEXITCODE -ne 0 -or -not (($id -join '').Trim())) { throw 'Synthetic PostgreSQL 17 container creation failed.' }
  $createdContainer = $true
  $details = (docker inspect $container | ConvertFrom-Json)[0]
  if ($details.Image -ne $imageId -or $details.State.Status -ne 'running') { throw 'Container image/state verification failed.' }
  $published = @($details.NetworkSettings.Ports.'5432/tcp')
  if ($published.Count -ne 1 -or $published[0].HostIp -ne $hostAddress -or $published[0].HostPort -ne $Port) { throw 'Container is not bound exclusively to the requested loopback port.' }
  if (@($details.Mounts | Where-Object { $_.Type -eq 'volume' }).Count -ne 0) { throw 'Named volume detected; expected tmpfs-only database.' }
  if (@($details.Mounts | Where-Object { $_.Destination -eq '/run/secrets/pgpass' -and $_.Source -eq $secretPath -and -not $_.RW }).Count -ne 1) { throw 'Protected read-only secret mount verification failed.' }
  if (-not $details.HostConfig.Tmpfs.PSObject.Properties['/var/lib/postgresql/data'] -or -not $details.HostConfig.Tmpfs.PSObject.Properties['/var/run/postgresql']) { throw 'PostgreSQL data/socket must be tmpfs.' }
  $ready = $false
  for ($attempt = 0; $attempt -lt 60; $attempt++) {
    docker exec $container pg_isready -U postgres -d $db | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $ready) { throw 'Synthetic PostgreSQL did not become ready.' }
  Remove-Item -LiteralPath $secretPath -Force
  $createdSecret = $false

  $roleSql = @"
CREATE ROLE $migrationRole LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$migrationPassword';
CREATE ROLE $appRole LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$appPassword';
CREATE ROLE $observerRole LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$observerPassword';
ALTER DATABASE $db OWNER TO $migrationRole;
GRANT CONNECT ON DATABASE $db TO $appRole, $observerRole;
GRANT CREATE, USAGE ON SCHEMA public TO $migrationRole;
"@
  Invoke-BootstrapSql $roleSql 'Synthetic roles/database setup'
  $node = (Get-Command node.exe -ErrorAction Stop).Source
  $migrationEnv = @{
    PATH = "$(Split-Path -Path $node -Parent);$env:SystemRoot\System32"; SystemRoot = $env:SystemRoot; WINDIR = $env:WINDIR; TEMP = $env:TEMP; TMP = $env:TEMP
    NODE_ENV = 'test'; NODE_PATH = $dependencyModules; TS_NODE_TRANSPILE_ONLY = 'true'; DB_HOST = $hostAddress; DB_PORT = $Port; DB_USER = $migrationRole; DB_PASSWORD = $migrationPassword; DB_DATABASE = $db; DB_SSL = 'false'
    DB_BOOTSTRAP_CONFIRM = "${hostAddress}:${Port}/${db}"; TENANT_RECOVERY_APP_ROLE = $appRole
  }
  $migrationOutput = Invoke-MaskedChild $node $backend @((Join-Path $dependencyModules 'ts-node/dist/bin.js'), '--project', (Join-Path $backend 'tsconfig.json'), (Join-Path $backend 'src/run-migrations.ts')) $migrationEnv 'Candidate migrations'
  $migrationText = [string]$migrationOutput
  $baselineMarker = if ($migrationText -match '(?i)Baseline\s+fresh-baseline') { 'fresh-baseline' } elseif ($migrationText -match '(?i)Baseline\s+existing-installation') { 'existing-installation' } else { 'not-reported' }
  $completedMarker = if ($migrationText -match '(?i)Migrations concluídas com sucesso') { 'present' } else { 'not-reported' }
  $migrationCount = if ($migrationText -match '(?i)(\d+) migration\(s\) executada') { $Matches[1] } else { 'not-reported' }
  Write-Output "MIGRATION_OUTPUT_MARKERS=baseline:$baselineMarker;completed:$completedMarker;count:$migrationCount"
  $schemaFlags = (docker exec $container psql -U postgres -d $db -X -qAt -v ON_ERROR_STOP=1 -c "SELECT (to_regclass('public.tenants') IS NOT NULL)::text||'|'||(to_regclass('public.plans') IS NOT NULL)::text||'|'||(to_regclass('public.subscriptions') IS NOT NULL)::text||'|'||(to_regclass('public.payment_transactions') IS NOT NULL)::text" 2>$null).Trim()
  $baselineFlags = (docker exec $container psql -U postgres -d $db -X -qAt -v ON_ERROR_STOP=1 -c "SELECT current_database()||'|'||current_user||'|'||(to_regclass('public.pubsystem_schema_baseline') IS NOT NULL)::text||'|'||(to_regclass('public.migrations') IS NOT NULL)::text" 2>$null).Trim()
  if ($LASTEXITCODE -ne 0 -or $schemaFlags -ne 'true|true|true|true') { throw "Canonical migration run lacks required billing relations (schema flags=$schemaFlags; baseline metadata=$baselineFlags)." }
  $grantSql = @"
GRANT USAGE ON SCHEMA public TO $appRole, $observerRole;
GRANT SELECT ON public.tenants, public.payment_configs, public.plans TO $appRole, $observerRole;
GRANT SELECT, INSERT, UPDATE ON public.subscriptions, public.payment_transactions TO $appRole;
GRANT SELECT ON public.subscriptions, public.payment_transactions TO $observerRole;
GRANT SELECT ON public.migrations TO $observerRole;
"@
  Invoke-BootstrapSql $grantSql 'Scoped test grants'
  $roleCheck = (docker exec $container psql -U postgres -d $db -X -qAt -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_roles WHERE rolname IN ('$appRole','$observerRole') AND rolsuper=false AND rolbypassrls=false AND oid<>(SELECT datdba FROM pg_database WHERE datname=current_database())" 2>$null).Trim()
  if ($LASTEXITCODE -ne 0 -or $roleCheck -ne '2') { throw 'App/observer role safety preflight failed.' }

  $envTest = @{
    PATH = "$(Split-Path -Path $node -Parent);$env:SystemRoot\System32"; SystemRoot = $env:SystemRoot; WINDIR = $env:WINDIR; TEMP = $env:TEMP; TMP = $env:TEMP
    NODE_ENV = 'test'; NODE_PATH = $dependencyModules; DATABASE_URL = ''; OP41_PG_TEST_PORT = $Port
    APP_DB_HOST = $hostAddress; APP_DB_PORT = $Port; APP_DB_USER = $appRole; APP_DB_PASSWORD = $appPassword; APP_DB_DATABASE = $db
    OBSERVER_DB_HOST = $hostAddress; OBSERVER_DB_PORT = $Port; OBSERVER_DB_USER = $observerRole; OBSERVER_DB_PASSWORD = $observerPassword; OBSERVER_DB_DATABASE = $db
    OP41_MIGRATION_DB_HOST = $hostAddress; OP41_MIGRATION_DB_PORT = $Port; OP41_MIGRATION_DB_USER = $migrationRole; OP41_MIGRATION_DB_PASSWORD = $migrationPassword; OP41_MIGRATION_DB_DATABASE = $db
    TENANT_RECOVERY_APP_ROLE = $appRole
  }
  $jestArgs = @((Join-Path $dependencyModules 'jest/bin/jest.js'), '--config', './test/jest-integration.json', '--runInBand', '--no-cache', '--runTestsByPath', 'test/integration/preapproval-idempotency.postgres.spec.ts')
  $stdout = Invoke-MaskedChild $node $backend $jestArgs $envTest 'Billing/admission PostgreSQL 17 spec'
  $plain = [regex]::Replace($stdout, "`e\[[0-9;]*[A-Za-z]", '')
  if ($plain -notmatch '(?m)^Test Suites:\s*1 passed,\s*1 total\s*$' -or $plain -notmatch '(?m)^Tests:\s*(?:\d+ skipped,\s*)?\d+ passed,\s*\d+ total\s*$') { throw 'Jest did not report the Billing/admission suite passing; output suppressed.' }
  $counts = [regex]::Match($plain, '(?m)^Tests:\s*(?<line>.+)$').Groups['line'].Value.Trim()
  Write-Output "BILLING_PG17=PASS;HEAD=$head;SUITE=preapproval-idempotency.postgres.spec.ts;TESTS=$counts;DB=$db;CONTAINER=$container;PORT=${hostAddress}:${Port};TMPFS=true;APP_OBSERVER_NOBYPASS=true;PROVIDER_HTTP=NONE"
  $stdout = $null; $plain = $null; $roleSql = $null; $grantSql = $null; $migrationOutput = $null
  Write-Output "SCHEMA_FLAGS=$schemaFlags;BASELINE_METADATA=$baselineFlags"
} catch {
  Write-Output "BILLING_PG17=FAIL;HEAD=$expectedHead;ERROR=$($_.Exception.Message);DB=$db;CONTAINER=$container;PORT=${hostAddress}:${Port};CONTAINER_RETAINED=$createdContainer"
  throw
} finally {
  if ($createdContainer) {
    $state = docker inspect $container --format '{{.State.Status}}' 2>$null
    if (($state -join '').Trim() -eq 'running') { docker stop $container | Out-Null }
    $finalState = docker inspect $container --format '{{.State.Status}}' 2>$null
    if (($finalState -join '').Trim() -ne 'exited') { Write-Output 'CONTAINER_STOP_STATE=UNVERIFIED;RETAINED=true;REMOVED=false' }
    else { Write-Output 'CONTAINER_STOP_STATE=exited;RETAINED=true;REMOVED=false' }
  }
  if ($createdSecret -and (Test-Path -LiteralPath $secretPath)) { Remove-Item -LiteralPath $secretPath -Force }
  $adminPassword = $null; $migrationPassword = $null; $appPassword = $null; $observerPassword = $null
  $migrationEnv = $null; $envTest = $null; $roleSql = $null; $grantSql = $null; $migrationOutput = $null; $migrationSummary = $null
}

