param([switch]$PreflightOnly)

$ErrorActionPreference = 'Stop'

# Creates a distinct, loopback-only PostgreSQL 16 container. It has no named
# volume; PGDATA is tmpfs. The container is stopped, not removed, after the run.
# No credentials are placed in arguments, output, or persistent files.

$root = 'C:\tmp\pubsystem-gate7-retomada-07'
$worktree = Join-Path $root '.worktrees/op34-billing-confirmation'
$backend = Join-Path $worktree 'backend'
$billingArtifacts = Join-Path $root 'artifacts/op41/billing'
$candidate = Join-Path $root '.worktrees/op40-payment-config-secret-preservation'
$worktreeSafe = (Resolve-Path -LiteralPath $worktree).Path.Replace('\','/')
$candidateSafe = (Resolve-Path -LiteralPath $candidate).Path.Replace('\','/')
$bootstrapBackend = Join-Path $billingArtifacts 'bootstrap-719-source/backend'
$bootstrapModules = Join-Path $bootstrapBackend 'node_modules'
$dependencyModules = Join-Path $candidate 'backend/node_modules'
$runtime = Join-Path $billingArtifacts 'run-cron-auto-postgres-op41.ps1'
$database = 'op41_billing_cancellation_test'
$appRole = 'op41_billing_runner'
$container = 'pubsystem-op41-cron-runtime-20261205-k'
$postgresImage = 'postgres:16'
$postgresImageId = 'sha256:17e67d7b9890c99b055ba1e0d5c5be4ec27c9d3a72bda32db24a5e5d8a85af0c'
$hostPort = '55498'
$hostAddress = '127.0.0.1'
$expectedCommit = 'e0dcf1f21065e4d1ef063f42b75f2d8a6f23fadb'
$adminPasswordFile = $null
$adminPassword = $null
$appPassword = $null
$containerCreated = $false
$nodeModulesJunctionCreated = $false
$originalAppPassword = Get-Item Env:OP41_BILLING_TEST_DB_PASSWORD -ErrorAction SilentlyContinue
$originalAppPort = Get-Item Env:OP41_BILLING_TEST_DB_PORT -ErrorAction SilentlyContinue

function Invoke-PgRead([string]$Db, [string]$Sql) {
  $result = docker exec $container psql -U postgres -d $Db -v ON_ERROR_STOP=1 -Atqc $Sql
  if ($LASTEXITCODE -ne 0) { throw 'Read-only PostgreSQL preflight failed.' }
  return (($result -join "`n").Trim())
}

function Invoke-PgBootstrapSql([string]$Db, [string]$Sql) {
  $result = $Sql | docker exec -i $container psql -U postgres -d $Db -v ON_ERROR_STOP=1 -At
  if ($LASTEXITCODE -ne 0) { throw 'Synthetic PostgreSQL bootstrap SQL failed.' }
  return (($result -join "`n").Trim())
}

function Invoke-OfficialMigrations([string]$Secret, [string]$NodePath) {
  $psi = [System.Diagnostics.ProcessStartInfo]::new()
  $psi.FileName = $NodePath
  $psi.WorkingDirectory = $billingArtifacts
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  [void]$psi.ArgumentList.Add((Join-Path $candidate 'backend/node_modules/ts-node/dist/bin.js'))
  [void]$psi.ArgumentList.Add('--project')
  [void]$psi.ArgumentList.Add((Join-Path $bootstrapBackend 'tsconfig.json'))
  [void]$psi.ArgumentList.Add((Join-Path $bootstrapBackend 'src/run-migrations.ts'))
  $psi.Environment.Clear()
  $psi.Environment['PATH'] = "$(Split-Path -Path $NodePath -Parent);$env:SystemRoot\System32"
  $psi.Environment['SystemRoot'] = $env:SystemRoot
  $psi.Environment['WINDIR'] = $env:WINDIR
  $psi.Environment['TEMP'] = $env:TEMP
  $psi.Environment['TMP'] = $env:TEMP
  $psi.Environment['NODE_PATH'] = Join-Path $candidate 'backend/node_modules'
  $psi.Environment['NODE_ENV'] = 'test'
  $psi.Environment['TS_NODE_PROJECT'] = Join-Path $bootstrapBackend 'tsconfig.json'
  $psi.Environment['DB_HOST'] = $hostAddress
  $psi.Environment['DB_PORT'] = $hostPort
  $psi.Environment['DB_USER'] = 'postgres'
  $psi.Environment['DB_PASSWORD'] = $Secret
  $psi.Environment['DB_DATABASE'] = $database
  $psi.Environment['DB_SSL'] = 'false'
  $psi.Environment['DB_BOOTSTRAP_CONFIRM'] = "${hostAddress}:${hostPort}/${database}"

  $process = [System.Diagnostics.Process]::Start($psi)
  $stdoutTask = $process.StandardOutput.ReadToEndAsync()
  $stderrTask = $process.StandardError.ReadToEndAsync()
  $process.WaitForExit()
  $stdout = $stdoutTask.GetAwaiter().GetResult()
  $stderr = $stderrTask.GetAwaiter().GetResult()
  $code = $process.ExitCode
  $psi.Environment.Clear()
  $process.Dispose()
  if ($code -ne 0) {
    $errorName = 'Error'
    $driverCode = 'NONE'
    $migrationLocation = 'NONE'
    # Emit only allowlisted exception name, SQLSTATE, and migration filename/line.
    # Never print raw output, query, parameters, stack, environment, or credentials.
    $combined = "$stdout`n$stderr"
    foreach ($allowedName in @('QueryFailedError','TSError','MODULE_NOT_FOUND','TypeError','ReferenceError')) {
      if ($combined -match [regex]::Escape($allowedName)) { $errorName = $allowedName; break }
    }
    if ($combined -match '(?im)^\s*code:\s*[''\"](?<code>[A-Z0-9]{5})[''\"]\s*,?\s*$') { $driverCode = $Matches.code }
    elseif ($combined -match '(?i)SQLSTATE\s*[:=]?\s*([A-Z0-9]{5})') { $driverCode = $Matches[1] }
    if ($combined -match '(?i)(?<migration>\d{13}-[A-Za-z0-9_-]+\.ts):(?<line>\d+)') { $migrationLocation = "$($Matches.migration):$($Matches.line)" }
    $combined = $null
    throw "Official db:install failed (exit $code; error=$errorName; driverCode=$driverCode; migration=$migrationLocation); raw output was suppressed."
  }
  $stdout = $null
  $stderr = $null
}

function Set-RestrictedSecretFile([string]$Path, [string]$Value) {
  [System.IO.File]::WriteAllText($Path, $Value, [System.Text.UTF8Encoding]::new($false))
  $acl = Get-Acl -LiteralPath $Path
  $acl.SetAccessRuleProtection($true, $false)
  $identities = @(
    [System.Security.Principal.WindowsIdentity]::GetCurrent().User,
    [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'),
    [System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
  )
  foreach ($identity in $identities) {
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($identity,[System.Security.AccessControl.FileSystemRights]::FullControl,[System.Security.AccessControl.AccessControlType]::Allow)
    [void]$acl.AddAccessRule($rule)
  }
  Set-Acl -LiteralPath $Path -AclObject $acl
}

function Invoke-OfflineBootstrapTypecheck([string]$NodePath) {
  $psi = [System.Diagnostics.ProcessStartInfo]::new()
  $psi.FileName = $NodePath
  $psi.WorkingDirectory = $billingArtifacts
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  [void]$psi.ArgumentList.Add((Join-Path $dependencyModules 'typescript/bin/tsc'))
  [void]$psi.ArgumentList.Add('--noEmit')
  [void]$psi.ArgumentList.Add('--incremental')
  [void]$psi.ArgumentList.Add('false')
  [void]$psi.ArgumentList.Add('--pretty')
  [void]$psi.ArgumentList.Add('false')
  [void]$psi.ArgumentList.Add('--project')
  [void]$psi.ArgumentList.Add((Join-Path $bootstrapBackend 'tsconfig.json'))
  $psi.Environment.Clear()
  $psi.Environment['PATH'] = "$(Split-Path -Path $NodePath -Parent);$env:SystemRoot\System32"
  $psi.Environment['SystemRoot'] = $env:SystemRoot
  $psi.Environment['WINDIR'] = $env:WINDIR
  $psi.Environment['TEMP'] = $env:TEMP
  $psi.Environment['TMP'] = $env:TEMP
  $psi.Environment['NODE_ENV'] = 'test'
  $process = [System.Diagnostics.Process]::Start($psi)
  try {
    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    $process.WaitForExit()
    $stdout = $stdoutTask.GetAwaiter().GetResult()
    $stderr = $stderrTask.GetAwaiter().GetResult()
    $code = $process.ExitCode
    if ($code -ne 0) {
      $combined = "$stdout`n$stderr"
      $codes = @([regex]::Matches($combined, '(?<![A-Z0-9])TS\d{4}(?!\d)') | ForEach-Object { $_.Value } | Sort-Object -Unique)
      $counts = @{}
      foreach ($match in [regex]::Matches($combined, '(?m)^.+?\((?<line>\d+),(?<col>\d+)\): error (?<code>TS\d{4}):')) {
        $codeName = $match.Groups['code'].Value
        if (-not $counts.ContainsKey($codeName)) { $counts[$codeName] = 0 }
        $counts[$codeName]++
      }
      $codeSummary = ($counts.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ','
      $combined = $null
      throw "Offline 719 TypeScript preflight failed (diagnosticCodes=$($codes -join ',');locations=$codeSummary); raw diagnostics suppressed."
    }
    Write-Output 'OFFLINE_TSC=PASS;SOURCE=719e1e51;NO_EMIT=true;RAW_DIAGNOSTICS=SUPPRESSED'
  } finally {
    $psi.Environment.Clear()
    $process.Dispose()
    $stdout = $null
    $stderr = $null
  }
}

# Non-destructive allowlist preflight. It reads only image/name/port/code metadata.
$actualCommit = (git -c "safe.directory=$worktreeSafe" -C $worktree rev-parse HEAD).Trim()
$status = git -c "safe.directory=$worktreeSafe" -C $worktree status --porcelain
if ($actualCommit -ne $expectedCommit -or $status) { throw 'Billing source must be the clean e0dcf1f2 worktree.' }
if (-not (Test-Path -LiteralPath $runtime) -or -not (Test-Path -LiteralPath (Join-Path $candidate 'backend/node_modules/ts-node/dist/bin.js'))) { throw 'Official migration runner/dependencies unavailable.' }
if (Test-Path -LiteralPath (Join-Path $billingArtifacts '.env')) { throw 'Billing artifact cwd contains .env; refuse migration bootstrap.' }
$snapshotPath = Join-Path $bootstrapBackend 'src/database/bootstrap/v1-entity-snapshot-08e204.sql'
if (-not (Test-Path -LiteralPath (Join-Path $bootstrapBackend 'src/database/bootstrap.ts')) -or -not (Test-Path -LiteralPath (Join-Path $bootstrapBackend 'src/database/migrations/1795110000000-CreateSchemaBootstrapMetadata.ts')) -or (Test-Path -LiteralPath (Join-Path $bootstrapBackend 'src/database/migrations/1795120000000-EnableSubscriptionRowLevelSecurity.ts'))) { throw 'Bootstrap source is not the reviewed 719e1e51 migration set.' }
if ((Get-FileHash -LiteralPath $snapshotPath -Algorithm SHA256).Hash -ne 'DC0CBB1690EE7922BD3023857B31D7F320481768465FAA3F957F129560FA1288') { throw 'Pinned 719e1e51 baseline snapshot hash mismatch.' }
$manifest = git -c "safe.directory=$candidateSafe" -C $candidate ls-tree -r --name-only 719e1e5184ffb660decc117419f74f01cdf72542 -- backend/src/database/migrations
$migrationFiles = @($manifest | Where-Object { $_ -match '\.(ts|js)$' })
if ($LASTEXITCODE -ne 0 -or $migrationFiles.Count -ne 53 -or @($migrationFiles | Where-Object { $_ -match '1795120000000' }).Count -ne 0) { throw 'Reviewed 719e1e51 migration tree provenance failed.' }
$lockAtCommit = (git -c "safe.directory=$candidateSafe" -C $candidate rev-parse '719e1e5184ffb660decc117419f74f01cdf72542:backend/package-lock.json').Trim()
$lockAtHead = (git -c "safe.directory=$candidateSafe" -C $candidate rev-parse 'HEAD:backend/package-lock.json').Trim()
$packageAtCommit = (git -c "safe.directory=$candidateSafe" -C $candidate rev-parse '719e1e5184ffb660decc117419f74f01cdf72542:backend/package.json').Trim()
$packageAtHead = (git -c "safe.directory=$candidateSafe" -C $candidate rev-parse 'HEAD:backend/package.json').Trim()
if ($lockAtCommit -ne $lockAtHead -or $packageAtCommit -ne $packageAtHead) { throw 'Shared dependencies differ from the 719e1e51 lockfile.' }
$wrapperSource = Get-Content -LiteralPath $PSCommandPath -Raw
if ($wrapperSource -notmatch 'Invoke-PgRead\s+\$database\s+"SELECT count\(\*\) FROM migrations"' -or $wrapperSource -match 'Invoke-PgRead\s+[''\"]postgres[''\"]\s+[''\"][^\r\n]*FROM migrations') { throw 'Migration probes must target only the allowlisted synthetic database.' }
$runtimeSource = Get-Content -LiteralPath $runtime -Raw
if (-not $runtimeSource.Contains('return $Identity -eq "$database|public|local"') -or $runtimeSource -match '\$database\|public\|5432') { throw 'Admin socket identity probe must require the exact test database/public schema and local socket.' }
if ($runtimeSource -notmatch 'docker exec \$container psql -U postgres -d \$database[^\r\n]*FROM pg_roles' -or $runtimeSource -match 'docker exec \$container psql -U postgres -d postgres[^\r\n]*FROM pg_roles') { throw 'Application role flags must be read only through the allowlisted synthetic database.' }
$databaseProbeLines = @($wrapperSource -split "`r?`n" | Where-Object { $_ -match '^\s*(?:(?:\$[A-Za-z][A-Za-z0-9_]*\s*=\s*)?Invoke-Pg(?:Read|BootstrapSql)|docker exec \$container pg_isready)' })
if (-not $databaseProbeLines.Count -or @($databaseProbeLines | Where-Object { $_ -notmatch '\$database' }).Count) { throw 'All SQL and readiness probes must connect only to the allowlisted synthetic database.' }
$dependencyModulesSafe = (Resolve-Path -LiteralPath $dependencyModules).Path
if (Test-Path -LiteralPath $bootstrapModules) { throw 'Export already contains node_modules; refusing to alter its existing contents.' }
$actualImageId = docker image inspect $postgresImage --format '{{.Id}}'
if ($LASTEXITCODE -ne 0 -or (($actualImageId -join '').Trim() -ne $postgresImageId)) { throw 'Expected local PostgreSQL 16 image not present.' }
$nameCollision = docker ps -a --filter "name=^/$container$" --format '{{.Names}}'
if (($nameCollision -join '').Trim()) { throw 'Dedicated container name already exists; no resources were changed.' }
$portListeners = @(Get-NetTCPConnection -LocalPort ([int]$hostPort) -State Listen -ErrorAction SilentlyContinue)
if ($portListeners.Count -ne 0) { throw '127.0.0.1:55498 is already occupied; no resources were changed.' }
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$runId = [Guid]::NewGuid().ToString('N')
$adminPasswordFile = Join-Path $env:TEMP "op41-pg-admin-$runId.secret"
if (Test-Path -LiteralPath $adminPasswordFile) { throw 'Temporary credential file collision; no resources were changed.' }
$adminPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$appPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))

try {
  New-Item -ItemType Junction -Path $bootstrapModules -Target $dependencyModulesSafe | Out-Null
  $nodeModulesJunctionCreated = $true
  $junction = Get-Item -LiteralPath $bootstrapModules -Force
  $junctionTarget = @($junction.Target)
  if ($junction.LinkType -ne 'Junction' -or $junctionTarget.Count -ne 1 -or [IO.Path]::GetFullPath($junctionTarget[0]) -ne [IO.Path]::GetFullPath($dependencyModulesSafe)) { throw 'Temporary dependency junction does not match the exact allowlisted node_modules target.' }
  Invoke-OfflineBootstrapTypecheck $nodePath
  if ($PreflightOnly) { Write-Output 'PREFLIGHT_ONLY=PASS;NO_DATABASE_OR_CONTAINER_TOUCHED'; return }

  Set-RestrictedSecretFile $adminPasswordFile $adminPassword
  $mountSpec = "type=bind,source=$adminPasswordFile,target=/run/secrets/pgpass,readonly"
  $containerId = docker run -d --name $container --publish "${hostAddress}:${hostPort}:5432" --mount $mountSpec --tmpfs '/var/lib/postgresql/data:rw,size=1024m' --tmpfs '/var/run/postgresql:rw,size=16m' -e 'POSTGRES_USER=postgres' -e "POSTGRES_PASSWORD_FILE=/run/secrets/pgpass" -e "POSTGRES_DB=$database" -e 'PGDATA=/var/lib/postgresql/data/pgdata' $postgresImage
  if ($LASTEXITCODE -ne 0 -or -not (($containerId -join '').Trim())) { throw 'Could not start the new isolated PostgreSQL instance.' }
  $containerCreated = $true

  $actualContainerImage = docker inspect $container --format '{{.Image}}'
  $actualState = docker inspect $container --format '{{.State.Status}}'
  $portsJson = docker inspect $container --format '{{json .NetworkSettings.Ports}}'
  $mountsJson = docker inspect $container --format '{{json .Mounts}}'
  $tmpfsJson = docker inspect $container --format '{{json .HostConfig.Tmpfs}}'
  if ($LASTEXITCODE -ne 0 -or (($actualContainerImage -join '').Trim() -ne $postgresImageId) -or (($actualState -join '').Trim() -ne 'running')) { throw 'New PostgreSQL container identity/state mismatch.' }
  $portMap = ($portsJson -join '') | ConvertFrom-Json
  $published = @($portMap.'5432/tcp')
  $publishedCount = @($portMap.PSObject.Properties | ForEach-Object { @($_.Value) | Where-Object { $_ } }).Count
  if ($published.Count -ne 1 -or $published[0].HostIp -ne $hostAddress -or $published[0].HostPort -ne $hostPort -or $publishedCount -ne 1) { throw 'New database is not published exclusively on 127.0.0.1:55498.' }
  $mounts = ($mountsJson -join '') | ConvertFrom-Json
  $tmpfs = ($tmpfsJson -join '') | ConvertFrom-Json
  if (@($mounts | Where-Object { $_.Type -eq 'volume' }).Count -ne 0 -or -not $tmpfs.PSObject.Properties['/var/lib/postgresql/data'] -or -not $tmpfs.PSObject.Properties['/var/run/postgresql']) { throw 'Container must use tmpfs only and no named volume.' }

  $ready = $false
  for ($attempt = 0; $attempt -lt 60; $attempt++) {
    docker exec $container pg_isready -U postgres -d $database | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $ready) { throw 'New isolated PostgreSQL did not become ready.' }
  if (Test-Path -LiteralPath $adminPasswordFile) { Remove-Item -LiteralPath $adminPasswordFile -Force }
  $adminPasswordFile = $null

  # Apply the official migration entrypoint from a .env-free cwd with a curated
  # child environment. Migrations run as the empty test DB bootstrap superuser.
  Invoke-OfficialMigrations $adminPassword $nodePath
  $migrationCount = Invoke-PgRead $database "SELECT count(*) FROM migrations"
  if ($migrationCount -ne '53') { throw "Expected 53 official migrations from 719e1e51, got $migrationCount." }
  $preCounts = Invoke-PgRead $database "SELECT (SELECT count(*) FROM tenants)||'|'||(SELECT count(*) FROM subscriptions)||'|'||(SELECT count(*) FROM payment_configs WHERE enabled=true)||'|'||(SELECT count(*) FROM tenants WHERE slug='default')"
  if ($preCounts -ne '1|0|0|1') { throw "Unexpected canonical baseline counts after db:install: $preCounts." }

  $roleSql = "CREATE ROLE $appRole LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$appPassword'; GRANT CONNECT ON DATABASE $database TO $appRole;"
  Invoke-PgBootstrapSql $database $roleSql | Out-Null
  $grantSql = @"
GRANT USAGE ON SCHEMA public TO $appRole;
GRANT SELECT ON tenants TO $appRole;
GRANT SELECT,UPDATE ON subscriptions TO $appRole;
GRANT SELECT,INSERT,UPDATE ON tenant_timeline_events TO $appRole;
"@
  Invoke-PgBootstrapSql $database $grantSql | Out-Null
  $roleFlags = Invoke-PgRead $database "SELECT rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname='$appRole'"
  if ($roleFlags -notin @('f|f','false|false')) { throw 'App runtime role must remain NOSUPERUSER/NOBYPASSRLS.' }

  $env:OP41_BILLING_TEST_DB_PASSWORD = $appPassword
  $env:OP41_BILLING_TEST_DB_PORT = $hostPort
  & $runtime -Run -Ephemeral
  if ($LASTEXITCODE -ne 0) { throw 'Cron runtime harness did not pass.' }

  $postCounts = Invoke-PgRead $database "SELECT (SELECT count(*) FROM tenants)||'|'||(SELECT count(*) FROM subscriptions)||'|'||(SELECT count(*) FROM payment_configs WHERE enabled=true)||'|'||(SELECT count(*) FROM tenants WHERE slug='default')"
  if ($postCounts -ne '1|0|0|1') { throw "Synthetic fixtures were not cleaned back to the canonical baseline: $postCounts." }
  $rls = Invoke-PgRead $database "SELECT coalesce((SELECT relrowsecurity::text FROM pg_class WHERE oid='subscriptions'::regclass),'missing')"
  Write-Output "EPHEMERAL_CRON_RESULT=PASS;SCHEMA_SOURCE=719e1e5184ffb660decc117419f74f01cdf72542;APP_SOURCE=e0dcf1f21065e4d1ef063f42b75f2d8a6f23fadb;MATCHED_MIGRATIONS=52;EXTRA_MIGRATION=179511;SUBSCRIPTIONS_RLS_179512=ABSENT;CONTAINER=$container;DATABASE=$database;MIGRATIONS=$migrationCount;BASELINE=$preCounts;APP_ROLE_NOBYPASSRLS=true;SUBSCRIPTIONS_RLS=$rls;PORT=127.0.0.1:55498"
} finally {
  if ($containerCreated) {
    $state = docker inspect $container --format '{{.State.Status}}' 2>$null
    if (($state -join '').Trim() -eq 'running') { docker stop $container | Out-Null }
  }
  if ($adminPasswordFile -and (Test-Path -LiteralPath $adminPasswordFile)) { Remove-Item -LiteralPath $adminPasswordFile -Force }
  if ($nodeModulesJunctionCreated) {
    $junction = Get-Item -LiteralPath $bootstrapModules -Force -ErrorAction SilentlyContinue
    if ($junction -and $junction.LinkType -eq 'Junction' -and [IO.Path]::GetFullPath(@($junction.Target)[0]) -eq [IO.Path]::GetFullPath($dependencyModulesSafe)) {
      Remove-Item -LiteralPath $bootstrapModules -Force
    }
    if (Test-Path -LiteralPath $bootstrapModules) { Write-Output 'TEMP_JUNCTION_CLEANUP=FAILED;PATH=REDACTED' }
  }
  if ($originalAppPassword) { Set-Item Env:OP41_BILLING_TEST_DB_PASSWORD $originalAppPassword.Value }
  else { Remove-Item Env:OP41_BILLING_TEST_DB_PASSWORD -ErrorAction SilentlyContinue }
  if ($originalAppPort) { Set-Item Env:OP41_BILLING_TEST_DB_PORT $originalAppPort.Value }
  else { Remove-Item Env:OP41_BILLING_TEST_DB_PORT -ErrorAction SilentlyContinue }
  $adminPassword = $null
  $appPassword = $null
  $roleSql = $null
  $grantSql = $null
  $containerId = $null
}
