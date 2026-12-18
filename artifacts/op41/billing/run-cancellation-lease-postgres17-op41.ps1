param([switch]$PreflightOnly)

$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$worktree = Join-Path $root '.worktrees/op34-billing-confirmation'
$candidate = Join-Path $root '.worktrees/op40-payment-config-secret-preservation'
$candidateSafe = (Resolve-Path -LiteralPath $candidate).Path.Replace('\','/')
$backend = Join-Path $worktree 'backend'
$candidateBackend = Join-Path $candidate 'backend'
$artifactRoot = Join-Path $root 'artifacts/op41/billing'
$bootstrapBackend = Join-Path $artifactRoot 'bootstrap-719-source/backend'
$bootstrapModules = Join-Path $bootstrapBackend 'node_modules'
$candidateModules = Join-Path $candidateBackend 'node_modules'
$database = 'op41_billing_lease_test'
$container = 'pubsystem-op41-lease-runtime-20261205-f'
$hostAddress = '127.0.0.1'
$hostPort = '55499'
$postgresImage = 'postgres:17'
$postgresImageId = 'sha256:ff87138949ad9a46f32ff23bd6852b52ce024a13dffe9b4087be98292cdd3b4f'
$migrationRole = 'op41_lease_migrator'
$appRole = 'op41_lease_app'
$observerRole = 'op41_lease_observer'
$expectedAppCommit = 'e0dcf1f21065e4d1ef063f42b75f2d8a6f23fadb'
$schemaCommit = '719e1e5184ffb660decc117419f74f01cdf72542'
$expectedSpecHash = '858A709DB80DD7ED9AAB4B2AF4E7CA63E037923D7801068D622F47CB8E73FB2A'
$secretFile = $null
$containerCreated = $false
$junctionCreated = $false
$adminPassword = $null
$migrationPassword = $null
$appPassword = $null
$observerPassword = $null

function Invoke-ObserverRead([string]$Sql) {
  $output = docker exec $container psql -h /var/run/postgresql -U $observerRole -d $database -X -qAt -v ON_ERROR_STOP=1 -c $Sql 2>$null
  if ($LASTEXITCODE -ne 0) { throw 'Read-only query failed against the allowlisted synthetic database.' }
  return (($output -join "`n").Trim())
}

function Invoke-TargetBootstrap([string]$Sql) {
  $output = $Sql | docker exec -i $container psql -U postgres -d $database -X -qAt -v ON_ERROR_STOP=1 2>$null
  if ($LASTEXITCODE -ne 0) { throw 'Scoped role setup failed against the allowlisted synthetic database.' }
  return (($output -join "`n").Trim())
}

function Set-RestrictedSecretFile([string]$Path, [string]$Value) {
  [IO.File]::WriteAllText($Path, $Value, [Text.UTF8Encoding]::new($false))
  $acl = Get-Acl -LiteralPath $Path
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($sid in @(
    [Security.Principal.WindowsIdentity]::GetCurrent().User,
    [Security.Principal.SecurityIdentifier]::new('S-1-5-18'),
    [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
  )) {
    $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid, [Security.AccessControl.FileSystemRights]::FullControl, [Security.AccessControl.AccessControlType]::Allow)
    [void]$acl.AddAccessRule($rule)
  }
  Set-Acl -LiteralPath $Path -AclObject $acl
}

function Get-SanitizedChildFailure([string]$Purpose, [int]$ExitCode, [string]$Output) {
  $errorClass = 'Unclassified'
  foreach ($known in @('QueryFailedError','TSError','MODULE_NOT_FOUND','TypeError','ReferenceError')) {
    if ($Output.Contains($known)) { $errorClass = $known; break }
  }
  $sqlState = 'NONE'
  if ($Output -match '(?im)^\s*code:\s*[\x22''](?<code>[A-Z0-9]{5})[\x22'']\s*,?\s*$') { $sqlState = $Matches.code }
  elseif ($Output -match '(?i)SQLSTATE\s*[:=]?\s*([A-Z0-9]{5})') { $sqlState = $Matches[1] }
  $migrationFrame = 'NONE'
  if ($Output -match '(?i)(?<migration>\d{13}-[A-Za-z0-9_-]+\.ts):(?<line>\d+)') { $migrationFrame = "$($Matches.migration):$($Matches.line)" }

  $detail = 'NONE'
  if ($errorClass -eq 'TypeError') {
    if ($Output -match "(?im)^\s*TypeError:\s*Cannot read properties of (?<value>undefined|null) \(reading ['\x22](?<property>[A-Za-z_][A-Za-z0-9_]{0,63})['\x22]\)") {
      $detail = "read-$($Matches.value)-property:$($Matches.property)"
    } elseif ($Output -match '(?im)^\s*TypeError:\s*Cannot convert undefined or null to object\s*$') {
      $detail = 'convert-nullish-to-object'
    } elseif ($Output -match '(?im)^\s*TypeError:\s*([A-Za-z_$][A-Za-z0-9_$.]{0,63}) is not a function\s*$') {
      $symbol = $Matches[1]
      if ($symbol -in @('cancelSubscription','retryPendingSubscriptionCancellations','initialize','query','find','findOne','save','transaction','getRepository','setTenantTransactionContext')) { $detail = "not-function:$symbol" }
      else { $detail = 'not-function:unlisted-symbol' }
    } else {
      $detail = 'TypeError-template-unclassified'
    }
  }

  $firstFrame = 'NONE'
  $allowedFiles = 'payment-cancellation-policy\.postgres\.spec\.ts|payment\.service\.ts|PostgresQueryRunner\.js|EntityManager\.js|Repository\.js|DataSource\.js|client\.js|parser\.js|ts-jest-transformer\.js'
  foreach ($line in ($Output -split "`r?`n")) {
    if ($line -match "(?<file>$allowedFiles):(?<line>\d+):\d+") {
      $firstFrame = "$($Matches.file):$($Matches.line)"
      break
    }
  }
  return "$Purpose failed with exit $ExitCode (class=$errorClass; detail=$detail; frame=$firstFrame; sqlstate=$sqlState; migration=$migrationFrame); raw child output suppressed."
}

function Assert-SanitizerFixture {
  $fake = "TypeError: Cannot read properties of undefined (reading 'leaseUntil')`n    at Object.fake (C:\fake\payment-cancellation-policy.postgres.spec.ts:301:13)`nBearer fake-sentinel-secret"
  $summary = Get-SanitizedChildFailure 'Sanitizer fixture' 1 $fake
  if ($summary -notmatch 'class=TypeError; detail=read-undefined-property:leaseUntil; frame=payment-cancellation-policy\.postgres\.spec\.ts:301' -or $summary.Contains('fake-sentinel-secret') -or $summary.Contains('Bearer')) { throw 'Sanitized failure fixture failed or retained a sentinel.' }
}

function Invoke-Child([string]$NodePath, [string]$WorkingDirectory, [string[]]$Arguments, [hashtable]$ChildEnvironment, [string]$Purpose) {
  $psi = [Diagnostics.ProcessStartInfo]::new()
  $psi.FileName = $NodePath
  $psi.WorkingDirectory = $WorkingDirectory
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  foreach ($argument in $Arguments) { [void]$psi.ArgumentList.Add($argument) }
  $psi.Environment.Clear()
  foreach ($key in $ChildEnvironment.Keys) { $psi.Environment[$key] = [string]$ChildEnvironment[$key] }
  $process = [Diagnostics.Process]::Start($psi)
  try {
    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    if (-not $process.WaitForExit(600000)) {
      $process.Kill($true)
      throw "$Purpose exceeded its 10 minute limit; child streams were suppressed."
    }
    $stdout = $stdoutTask.GetAwaiter().GetResult()
    $stderr = $stderrTask.GetAwaiter().GetResult()
    $exitCode = $process.ExitCode
    if ($exitCode -ne 0) {
      $combined = "$stdout`n$stderr"
      $failureSummary = Get-SanitizedChildFailure $Purpose $exitCode $combined
      $stdout = $null; $stderr = $null; $combined = $null
      throw $failureSummary
    }
    return @{ ExitCode = $exitCode; Stdout = $stdout; Stderr = $stderr }
  } finally {
    $psi.Environment.Clear()
    $process.Dispose()
  }
}

function Invoke-OfflineBootstrapTypecheck([string]$NodePath) {
  $psi = [Diagnostics.ProcessStartInfo]::new()
  $psi.FileName = $NodePath
  $psi.WorkingDirectory = $artifactRoot
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  foreach ($argument in @((Join-Path $candidateModules 'typescript/bin/tsc'), '--noEmit', '--incremental', 'false', '--pretty', 'false', '--project', (Join-Path $bootstrapBackend 'tsconfig.json'))) { [void]$psi.ArgumentList.Add($argument) }
  $psi.Environment.Clear()
  $psi.Environment['PATH'] = "$(Split-Path -Path $NodePath -Parent);$env:SystemRoot\System32"
  $psi.Environment['SystemRoot'] = $env:SystemRoot
  $psi.Environment['WINDIR'] = $env:WINDIR
  $psi.Environment['TEMP'] = $env:TEMP
  $psi.Environment['TMP'] = $env:TEMP
  $psi.Environment['NODE_ENV'] = 'test'
  $process = [Diagnostics.Process]::Start($psi)
  try {
    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    if (-not $process.WaitForExit(600000)) { $process.Kill($true); throw 'Offline source 719 typecheck timed out.' }
    $stdout = $stdoutTask.GetAwaiter().GetResult()
    $stderr = $stderrTask.GetAwaiter().GetResult()
    if ($process.ExitCode -ne 0) {
      $diagnostics = "$stdout`n$stderr"
      $codes = @([regex]::Matches($diagnostics, '(?<![A-Z0-9])TS\d{4}(?!\d)') | ForEach-Object { $_.Value } | Sort-Object -Unique)
      $diagnostics = $null; $stdout = $null; $stderr = $null
      throw "Offline source 719 typecheck failed (diagnosticCodes=$($codes -join ',')); raw output suppressed."
    }
    $stdout = $null; $stderr = $null
  } finally {
    $psi.Environment.Clear()
    $process.Dispose()
  }
}

function Assert-SourceProvenance {
  $snapshot = Join-Path $bootstrapBackend 'src/database/bootstrap/v1-entity-snapshot-08e204.sql'
  if ((Get-FileHash -LiteralPath $snapshot -Algorithm SHA256).Hash -ne 'DC0CBB1690EE7922BD3023857B31D7F320481768465FAA3F957F129560FA1288') { throw 'Pinned source 719 snapshot checksum mismatch.' }
  if (-not (Test-Path -LiteralPath (Join-Path $bootstrapBackend 'src/database/bootstrap.ts')) -or -not (Test-Path -LiteralPath (Join-Path $bootstrapBackend 'src/database/migrations/1795110000000-CreateSchemaBootstrapMetadata.ts')) -or (Test-Path -LiteralPath (Join-Path $bootstrapBackend 'src/database/migrations/1795120000000-EnableSubscriptionRowLevelSecurity.ts'))) { throw 'Source 719 bootstrap/migration markers mismatch.' }

  $paths = @(
    'backend/package.json',
    'backend/package-lock.json',
    'backend/src/run-migrations.ts',
    'backend/src/database/bootstrap.ts',
    'backend/src/database/bootstrap/v1-entity-snapshot-08e204.sql',
    'backend/src/database/migrations/1795110000000-CreateSchemaBootstrapMetadata.ts'
  )
  foreach ($relative in $paths) {
    $expected = (git -c "safe.directory=$candidateSafe" -C $candidate rev-parse "$schemaCommit`:$relative").Trim()
    $local = Join-Path $bootstrapBackend $relative.Substring(8).Replace('/','\')
    if (-not (Test-Path -LiteralPath $local -PathType Leaf) -or (git -c "safe.directory=$candidateSafe" -C $candidate hash-object -- $local).Trim() -ne $expected) { throw "Source 719 pinned file mismatch: $($relative.Split('/')[-1])." }
  }
  $migrationPaths = @(git -c "safe.directory=$candidateSafe" -C $candidate ls-tree -r --name-only $schemaCommit -- backend/src/database/migrations | Where-Object { $_ -match '\.(ts|js)$' })
  if ($migrationPaths.Count -ne 53 -or @($migrationPaths | Where-Object { $_ -match '1795120000000' }).Count -ne 0) { throw 'Source 719 migration manifest mismatch.' }
  foreach ($relative in $migrationPaths) {
    $expected = (git -c "safe.directory=$candidateSafe" -C $candidate rev-parse "$schemaCommit`:$relative").Trim()
    $local = Join-Path $bootstrapBackend $relative.Substring(8).Replace('/','\')
    if (-not (Test-Path -LiteralPath $local -PathType Leaf) -or (git -c "safe.directory=$candidateSafe" -C $candidate hash-object -- $local).Trim() -ne $expected) { throw "Source 719 migration content mismatch: $($relative.Split('/')[-1])." }
  }
  $appSafe = (Resolve-Path -LiteralPath $worktree).Path.Replace('\','/')
  $appMigrationManifest = @(git -c "safe.directory=$appSafe" -C $worktree ls-tree -r --format='%(objectname) %(path)' $expectedAppCommit -- backend/src/database/migrations | Where-Object { $_ -match '\.(ts|js)$' })
  if ($appMigrationManifest.Count -ne 52) { throw 'Application candidate migration manifest is not the reviewed 52-migration set.' }
  $schemaBlobs = @{}
  foreach ($entry in $migrationPaths) {
    $blob = (git -c "safe.directory=$candidateSafe" -C $candidate rev-parse "$schemaCommit`:$entry").Trim()
    $schemaBlobs[$entry] = $blob
  }
  foreach ($entry in $appMigrationManifest) {
    $parts = $entry -split ' ', 2
    $path = $parts[1]
    if (-not $schemaBlobs.ContainsKey($path) -or $schemaBlobs[$path] -ne $parts[0]) { throw "Application/schema migration content differs: $($path.Split('/')[-1])." }
  }
  if ($schemaBlobs.ContainsKey('backend/src/database/migrations/1795120000000-EnableSubscriptionRowLevelSecurity.ts')) { throw 'RLS 179512 must not be part of this schema source.' }
  foreach ($relative in @('backend/package.json','backend/package-lock.json')) {
    $atCommit = (git -c "safe.directory=$candidateSafe" -C $candidate rev-parse "$schemaCommit`:$relative").Trim()
    $atHead = (git -c "safe.directory=$candidateSafe" -C $candidate rev-parse "HEAD`:$relative").Trim()
    if ($atCommit -ne $atHead) { throw 'Shared Node dependencies differ from source 719.' }
  }
}

function Assert-TestWorktree {
  $safe = (Resolve-Path -LiteralPath $worktree).Path.Replace('\','/')
  if ((git -c "safe.directory=$safe" -C $worktree rev-parse HEAD).Trim() -ne $expectedAppCommit) { throw 'Test source HEAD mismatch.' }
  if ((git -c "safe.directory=$safe" -C $worktree rev-parse --abbrev-ref HEAD).Trim() -ne 'op39/billing-tenant-retry') { throw 'Test source branch mismatch.' }
  $changed = @(git -c "safe.directory=$safe" -C $worktree diff --name-only)
  if ($changed.Count -ne 1 -or $changed[0] -ne 'backend/test/integration/payment-cancellation-policy.postgres.spec.ts') { throw 'Only the reviewed lease integration spec may be modified.' }
  $staged = @(git -c "safe.directory=$safe" -C $worktree diff --cached --name-only)
  if ($staged.Count -ne 0) { throw 'Unexpected staged changes in the test worktree.' }
  $status = @(git -c "safe.directory=$safe" -C $worktree status --porcelain)
  $expectedStatus = @(' M backend/test/integration/payment-cancellation-policy.postgres.spec.ts','?? .serena/')
  if (@($status | Where-Object { $_ -notin $expectedStatus }).Count -ne 0) { throw 'Unexpected unreviewed status entries in the test worktree.' }
  $spec = Join-Path $backend 'test/integration/payment-cancellation-policy.postgres.spec.ts'
  if ((Get-FileHash -LiteralPath $spec -Algorithm SHA256).Hash -ne $expectedSpecHash) { throw 'Reviewed lease integration spec checksum mismatch.' }
  $environmentFiles = @((Join-Path $artifactRoot '.env'), (Join-Path $backend '.env'), (Join-Path $backend '.env.test'))
  if (@($environmentFiles | Where-Object { Test-Path -LiteralPath $_ }).Count -ne 0) { throw 'Refusing to execute with an unreviewed .env file in a process working directory.' }
}

function Assert-ReadEvidenceUsesObserver {
  $source = Get-Content -LiteralPath $PSCommandPath -Raw
  $lines = @($source -split "`r?`n")
  if (@($lines | Where-Object { $_ -match '^\s*\$[A-Za-z][A-Za-z0-9_]*\s*=\s*Invoke-TargetRead\b' }).Count -ne 0) { throw 'Read-only SQL must use the observer helper.' }
  $psqlLines = @($lines | Where-Object { $_ -match '^\s*\$output\s*=.*docker exec.*psql' })
  $adminQueryLines = @($psqlLines | Where-Object { $_ -match 'psql -U postgres' -and $_ -match '\s-c(?:\s|$)' })
  if ($adminQueryLines.Count -ne 0) { throw 'Read-only SQL must not use the bootstrap superuser.' }
  if ($source -notmatch '(?s)function Invoke-ObserverRead\([^\)]*\).*?psql -h /var/run/postgresql -U \$observerRole -d \$database') { throw 'Observer read helper must connect by local socket to the exact test database.' }
  if ($source -notmatch 'Invoke-TargetBootstrap "GRANT SELECT ON public\.migrations TO \$observerRole;"') { throw 'Observer is missing the narrowly scoped migration-history read grant.' }
}

Assert-TestWorktree
Assert-ReadEvidenceUsesObserver
Assert-SanitizerFixture
Assert-SourceProvenance
if (Test-Path -LiteralPath $bootstrapModules) { throw 'Bootstrap dependency link already exists; refusing to alter it.' }
if (-not (Test-Path -LiteralPath (Join-Path $candidateModules 'ts-node/dist/bin.js')) -or -not (Test-Path -LiteralPath (Join-Path $backend 'node_modules/jest/bin/jest.js'))) { throw 'Pinned test/bootstrap dependencies are unavailable.' }
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$imageId = (docker image inspect $postgresImage --format '{{.Id}}').Trim()
if ($LASTEXITCODE -ne 0 -or $imageId -ne $postgresImageId) { throw 'Pinned local PostgreSQL 17 image is unavailable.' }
$existing = @(docker ps -a --filter "name=^/$container$" --format '{{.Names}}')
if ($existing.Count -ne 0) { throw 'Exact target container name already exists; nothing was changed.' }
$listeners = @(Get-NetTCPConnection -LocalPort ([int]$hostPort) -State Listen -ErrorAction SilentlyContinue)
if ($listeners.Count -ne 0) { throw '127.0.0.1:55499 is occupied; nothing was changed.' }
if ((docker info --format '{{.MemTotal}}').Trim() -as [long] -lt 4294967296) { throw 'Docker memory is below the 4 GiB runtime preflight.' }

$runId = [Guid]::NewGuid().ToString('N')
$secretFile = Join-Path $env:TEMP "op41-lease-pg-$runId.secret"
if (Test-Path -LiteralPath $secretFile) { throw 'Temporary secret path collision; nothing was changed.' }
$adminPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$migrationPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$appPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$observerPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$baseline = $null

try {
  New-Item -ItemType Junction -Path $bootstrapModules -Target (Resolve-Path -LiteralPath $candidateModules).Path | Out-Null
  $junctionCreated = $true
  $junction = Get-Item -LiteralPath $bootstrapModules -Force
  if ($junction.LinkType -ne 'Junction' -or [IO.Path]::GetFullPath(@($junction.Target)[0]) -ne [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $candidateModules).Path)) { throw 'Temporary dependency junction target mismatch.' }
  Invoke-OfflineBootstrapTypecheck $nodePath
  if ($PreflightOnly) { Write-Output 'PREFLIGHT=PASS;NO_CONTAINER_OR_DATABASE_TOUCHED;SOURCE=719;APP=e0dcf1f2;POSTGRES=17;PORT=127.0.0.1:55499'; return }
  Set-RestrictedSecretFile $secretFile $adminPassword
  $secretMount = "type=bind,source=$secretFile,target=/run/secrets/pgpass,readonly"
  $containerId = docker run -d --name $container --label 'op41.scope=synthetic-lease-test' --publish "${hostAddress}:${hostPort}:5432" --mount $secretMount --tmpfs '/var/lib/postgresql/data:rw,size=1024m' --tmpfs '/var/run/postgresql:rw,size=16m' -e 'POSTGRES_USER=postgres' -e 'POSTGRES_PASSWORD_FILE=/run/secrets/pgpass' -e "POSTGRES_DB=$database" -e 'PGDATA=/var/lib/postgresql/data/pgdata' $postgresImage
  if ($LASTEXITCODE -ne 0 -or -not (($containerId -join '').Trim())) { throw 'Isolated PostgreSQL container creation failed.' }
  $containerCreated = $true

  $inspect = (docker inspect $container | ConvertFrom-Json)[0]
  if ($inspect.Image -ne $postgresImageId -or $inspect.State.Status -ne 'running') { throw 'New container image or state does not match preflight.' }
  $published = @($inspect.NetworkSettings.Ports.'5432/tcp')
  if ($published.Count -ne 1 -or $published[0].HostIp -ne $hostAddress -or $published[0].HostPort -ne $hostPort) { throw 'PostgreSQL is not bound exclusively to the approved loopback port.' }
  if (@($inspect.Mounts | Where-Object { $_.Type -eq 'volume' }).Count -ne 0) { throw 'Named volume unexpectedly attached to ephemeral PostgreSQL.' }
  $secretMountCheck = @($inspect.Mounts | Where-Object { $_.Destination -eq '/run/secrets/pgpass' -and $_.Source -eq $secretFile -and -not $_.RW })
  if ($secretMountCheck.Count -ne 1) { throw 'PostgreSQL secret file mount is not the exact read-only temporary file.' }
  if (-not $inspect.HostConfig.Tmpfs.PSObject.Properties['/var/lib/postgresql/data'] -or -not $inspect.HostConfig.Tmpfs.PSObject.Properties['/var/run/postgresql']) { throw 'PostgreSQL data and socket are not both tmpfs.' }

  $ready = $false
  for ($attempt = 0; $attempt -lt 60; $attempt++) {
    docker exec $container pg_isready -U postgres -d $database | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $ready) { throw 'New PostgreSQL target did not become ready.' }
  Remove-Item -LiteralPath $secretFile -Force
  $secretFile = $null

  $roleSql = @"
CREATE ROLE $migrationRole LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$migrationPassword';
CREATE ROLE $appRole LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$appPassword';
CREATE ROLE $observerRole LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$observerPassword';
ALTER DATABASE $database OWNER TO $migrationRole;
GRANT CONNECT ON DATABASE $database TO $appRole, $observerRole;
GRANT CREATE, USAGE ON SCHEMA public TO $migrationRole;
"@
  Invoke-TargetBootstrap $roleSql | Out-Null
  $roleFlags = Invoke-ObserverRead "SELECT rolname||'|'||rolsuper::text||'|'||rolbypassrls::text||'|'||(oid=(SELECT datdba FROM pg_database WHERE datname=current_database()))::text FROM pg_roles WHERE rolname IN ('$migrationRole','$appRole','$observerRole') ORDER BY rolname"
  if ($roleFlags -ne "$appRole|false|false|false`n$migrationRole|false|false|true`n$observerRole|false|false|false") { throw 'Migration/app/observer role flags or ownership are not the expected isolated values.' }

  $migrationEnv = @{
    PATH = "$(Split-Path -Path $nodePath -Parent);$env:SystemRoot\System32"
    SystemRoot = $env:SystemRoot; WINDIR = $env:WINDIR; TEMP = $env:TEMP; TMP = $env:TEMP
    NODE_ENV = 'test'; NODE_PATH = $candidateModules; TS_NODE_PROJECT = Join-Path $bootstrapBackend 'tsconfig.json'
    DB_HOST = $hostAddress; DB_PORT = $hostPort; DB_DATABASE = $database; DB_USER = $migrationRole; DB_PASSWORD = $migrationPassword
    DB_SSL = 'false'; DB_BOOTSTRAP_CONFIRM = "${hostAddress}:${hostPort}/${database}"
  }
  $migration = Invoke-Child $nodePath $artifactRoot @((Join-Path $candidateModules 'ts-node/dist/bin.js'), '--project', (Join-Path $bootstrapBackend 'tsconfig.json'), (Join-Path $bootstrapBackend 'src/run-migrations.ts')) $migrationEnv 'Official db:install'
  Invoke-TargetBootstrap "GRANT SELECT ON public.migrations TO $observerRole;" | Out-Null
  $migrationCount = Invoke-ObserverRead 'SELECT count(*) FROM migrations'
  if ($migrationCount -ne '53') { throw 'Official db:install did not apply the expected migration set.' }
  $ownerAfterInstall = Invoke-ObserverRead "SELECT (SELECT r.rolname FROM pg_roles r JOIN pg_database d ON d.datdba=r.oid WHERE d.datname=current_database())||'|'||(SELECT rolsuper::text||'|'||rolbypassrls::text FROM pg_roles WHERE rolname='$migrationRole')"
  if ($ownerAfterInstall -ne "$migrationRole|false|false") { throw 'Migration role lost database ownership or has unsafe role flags.' }

  $grants = @"
GRANT USAGE ON SCHEMA public TO $appRole, $observerRole;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tenants, public.subscriptions, public.payment_configs, public.payment_transactions, public.plans, public.tenant_timeline_events TO $appRole, $observerRole;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO $appRole, $observerRole;
"@
  Invoke-TargetBootstrap $grants | Out-Null
  $baseline = Invoke-ObserverRead "SELECT (SELECT count(*) FROM tenants)||'|'||(SELECT count(*) FROM subscriptions)||'|'||(SELECT count(*) FROM payment_configs)||'|'||(SELECT count(*) FROM payment_transactions)||'|'||(SELECT count(*) FROM tenant_timeline_events)"
  $roleRuntimeCheck = Invoke-ObserverRead "SELECT count(*) FROM pg_roles WHERE rolname IN ('$appRole','$observerRole') AND rolsuper=false AND rolbypassrls=false AND oid<>(SELECT datdba FROM pg_database WHERE datname=current_database())"
  if ($roleRuntimeCheck -ne '2') { throw 'App/observer runtime roles must be NOSUPERUSER/NOBYPASSRLS and not database owners.' }

  $testEnv = @{
    PATH = "$(Split-Path -Path $nodePath -Parent);$env:SystemRoot\System32"
    SystemRoot = $env:SystemRoot; WINDIR = $env:WINDIR; TEMP = $env:TEMP; TMP = $env:TEMP
    NODE_ENV = 'test'; RUN_OP31_BILLING_CANCELLATION_PG = 'true'
    DB_HOST = $hostAddress; DB_PORT = $hostPort; DB_DATABASE = $database; DB_USER = $appRole; DB_PASSWORD = $appPassword
    DB_OBSERVER_USER = $observerRole; DB_OBSERVER_PASSWORD = $observerPassword; DB_SSL = 'false'
  }
  $testArgs = @(
    (Join-Path $backend 'node_modules/jest/bin/jest.js'),
    '--config', './test/jest-integration.json', '--runInBand', '--no-cache', '--runTestsByPath',
    'test/integration/payment-cancellation-policy.postgres.spec.ts',
    '--testNamePattern=holds the persisted row lease during an in-flight cancellation and suppresses a concurrent retry worker'
  )
  $test = Invoke-Child $nodePath $backend $testArgs $testEnv 'Focused lease PostgreSQL Jest test'
  $summary = [regex]::Replace($test.Stdout + $test.Stderr, "`e\[[0-9;]*[A-Za-z]", '')
  if ($summary -notmatch '(?m)^Tests:\s*(?:\d+ skipped,\s*)?1 passed,\s*5 total\s*$' -or $summary -notmatch '(?m)^Test Suites:\s*1 passed,\s*1 total\s*$') { throw 'Jest did not report exactly the focused lease test passing; child output suppressed.' }
  $test = $null; $summary = $null

  $afterBaseline = Invoke-ObserverRead "SELECT (SELECT count(*) FROM tenants)||'|'||(SELECT count(*) FROM subscriptions)||'|'||(SELECT count(*) FROM payment_configs)||'|'||(SELECT count(*) FROM payment_transactions)||'|'||(SELECT count(*) FROM tenant_timeline_events)"
  if ($afterBaseline -ne $baseline) { throw 'Test cleanup did not restore the pre-test synthetic table baseline.' }
  $gatewayEnabled = Invoke-ObserverRead 'SELECT count(*) FROM payment_configs WHERE enabled=true'
  if ($gatewayEnabled -ne '0') { throw 'Synthetic gateway configuration remains enabled after test cleanup.' }

  Write-Output "LEASE_TEST=PASS;APP_SHA=$expectedAppCommit;SCHEMA_SHA=$schemaCommit;MIGRATIONS=$migrationCount;DB=$database;BASELINE_RESTORED=true;APP_OBSERVER_NOBYPASS=true;PROVIDER_HTTP=NONE;CONTAINER=$container;PORT=${hostAddress}:${hostPort}"
} finally {
  if ($containerCreated) {
    $state = docker inspect $container --format '{{.State.Status}}' 2>$null
    if (($state -join '').Trim() -eq 'running') { docker stop $container | Out-Null }
    $finalState = docker inspect $container --format '{{.State.Status}}' 2>$null
    if (($finalState -join '').Trim() -ne 'exited') { Write-Output 'CONTAINER_STOP_STATE=UNVERIFIED;RETAINED=true' }
    else { Write-Output 'CONTAINER_STOP_STATE=exited;RETAINED=true;REMOVED=false' }
  }
  if ($secretFile -and (Test-Path -LiteralPath $secretFile)) { Remove-Item -LiteralPath $secretFile -Force }
  if ($junctionCreated) {
    $junction = Get-Item -LiteralPath $bootstrapModules -Force -ErrorAction SilentlyContinue
    if ($junction -and $junction.LinkType -eq 'Junction' -and [IO.Path]::GetFullPath(@($junction.Target)[0]) -eq [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $candidateModules).Path)) { Remove-Item -LiteralPath $bootstrapModules -Force }
  }
  $adminPassword = $null; $migrationPassword = $null; $appPassword = $null; $observerPassword = $null
  $roleSql = $null; $grants = $null; $migrationEnv = $null; $testEnv = $null
}

