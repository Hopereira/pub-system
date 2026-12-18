[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$SecretDirectory,
  [string]$BackendContext,
  [ValidatePattern('^[a-f0-9]{40}$')][string]$BackendRevision,
  [ValidatePattern('^sha256:[a-f0-9]{64}$')][string]$BackendImageId,
  [ValidatePattern('^pubsystem-backend:op41-[a-z0-9-]+$')][string]$BackendImage,
  [switch]$SkipProvisioning
)

$ErrorActionPreference = 'Stop'
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$composeEnv = Join-Path $SecretDirectory 'compose.env'
function ConvertTo-IPv4NetworkRange([string]$Cidr) {
  $parts = $Cidr.Split('/')
  if ($parts.Count -ne 2) { throw 'Docker network CIDR was malformed; refusing startup.' }
  $address = $null
  if (-not [Net.IPAddress]::TryParse($parts[0], [ref]$address)) { throw 'Docker network address was malformed; refusing startup.' }
  if ($address.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork) { return $null }
  $prefix = 0
  if (-not [int]::TryParse($parts[1], [ref]$prefix) -or $prefix -lt 0 -or $prefix -gt 32) { throw 'Docker network prefix was malformed; refusing startup.' }
  $bytes = $address.GetAddressBytes()
  [uint64]$number = ([uint64]$bytes[0] * 16777216) + ([uint64]$bytes[1] * 65536) + ([uint64]$bytes[2] * 256) + [uint64]$bytes[3]
  [uint64]$blockSize = [math]::Pow(2, 32 - $prefix)
  [uint64]$start = [math]::Floor($number / $blockSize) * $blockSize
  return [pscustomobject]@{ Start = $start; End = ($start + $blockSize - 1); Cidr = $Cidr }
}
function Assert-ProtectedLabPath([string]$Path, [bool]$Directory) {
  if (-not (Test-Path -LiteralPath $Path)) { throw 'Protected lab configuration path is missing.' }
  $item = Get-Item -LiteralPath $Path -Force
  if (($Directory -and -not $item.PSIsContainer) -or (-not $Directory -and $item.PSIsContainer)) { throw 'Protected lab configuration path has an unexpected type.' }
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Protected lab configuration cannot be a reparse point.' }
  $acl = Get-Acl -LiteralPath $Path
  if (-not $acl.AreAccessRulesProtected) { throw 'Protected lab configuration inherits ACLs; refusing operation.' }
  $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $ownerSid) { throw 'Protected lab configuration owner differs from the current user.' }
  $allowedSids = @($ownerSid, 'S-1-5-18')
  $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
  if ($rules.Count -ne 2) { throw 'Protected lab configuration ACL must contain only current user and SYSTEM.' }
  foreach ($rule in $rules) {
    if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or $rule.IsInherited -or $rule.IdentityReference.Value -notin $allowedSids -or (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) {
      throw 'Protected lab configuration ACL must grant full control only to current user and SYSTEM.'
    }
  }
}
Assert-ProtectedLabPath $SecretDirectory $true
$protectedNames = @('compose.env', 'postgres.env', 'migration.env', 'backend.env', 'credentials.txt')
if (-not $SkipProvisioning) { $protectedNames += 'seed.env' }
foreach ($protectedName in $protectedNames) {
  Assert-ProtectedLabPath (Join-Path $SecretDirectory $protectedName) $false
}
$composeArgs = @('--env-file', $composeEnv, '-f', (Join-Path $scriptRoot 'compose.yaml'))
$current = Get-Content -LiteralPath $composeEnv
$settings = @{}
foreach ($line in $current) {
  if ($line -match '^([A-Z0-9_]+)=(.*)$') { $settings[$matches[1]] = $matches[2] }
}
$projectLine = $current | Where-Object { $_ -like 'OP41_LAB_PROJECT=*' } | Select-Object -First 1
if (-not $projectLine) { throw 'Project identity missing from protected compose file.' }
$project = $projectLine.Substring('OP41_LAB_PROJECT='.Length)
if ($project -notmatch '^op41-lab-v2-[a-f0-9]{10}$') { throw 'Refusing to operate on an unexpected Compose project.' }
$subnetKeys = @('OP41_LAB_SUBNET', 'OP41_APP_SUBNET', 'OP41_SEED_SUBNET')
$configuredSubnetCount = @($subnetKeys | Where-Object { $settings.ContainsKey($_) }).Count
if ($configuredSubnetCount -eq 0) {
  $settings['OP41_LAB_SUBNET'] = '10.249.41.0/24'
  $settings['OP41_APP_SUBNET'] = '10.249.42.0/24'
  $settings['OP41_SEED_SUBNET'] = '10.249.43.0/24'
} elseif ($configuredSubnetCount -ne $subnetKeys.Count) {
  throw 'Protected Compose config contains a partial lab subnet configuration; refusing startup.'
}
$subnetValues = @()
foreach ($key in $subnetKeys) {
  $value = $settings[$key]
  if (-not $value -or $value -notmatch '^10\.249\.(\d{1,3})\.0/24$' -or [int]([regex]::Match($value, '^10\.249\.(\d{1,3})\.0/24$').Groups[1].Value) -gt 255) {
    throw 'Protected Compose config has an invalid lab network subnet; refusing startup.'
  }
  $subnetValues += $value
}
if (@($subnetValues | Select-Object -Unique).Count -ne 3) { throw 'Protected Compose config reuses a subnet; refusing startup.' }
$requestedRanges = @{}
foreach ($subnet in $subnetValues) { $requestedRanges[$subnet] = ConvertTo-IPv4NetworkRange $subnet }
$networkIds = @(docker network ls -q)
if ($LASTEXITCODE -ne 0) { throw 'Docker network collision preflight failed; refusing startup.' }
foreach ($networkId in $networkIds) {
  $networkIdentity = docker network inspect --format '{{.Name}}|{{range .IPAM.Config}}{{.Subnet}};{{end}}' $networkId
  if ($LASTEXITCODE -ne 0) { throw 'Docker network identity preflight failed; refusing startup.' }
  $parts = $networkIdentity.Trim().Split('|', 2)
  if ($parts.Count -ne 2 -or -not $parts[0]) { throw 'Docker network identity was incomplete; refusing startup.' }
  foreach ($existingCidr in @($parts[1].Split(';') | Where-Object { $_ })) {
    $existingRange = ConvertTo-IPv4NetworkRange $existingCidr
    if ($null -eq $existingRange) { continue }
    foreach ($candidateSubnet in $subnetValues) {
      $candidateRange = $requestedRanges[$candidateSubnet]
      $overlaps = $existingRange.Start -le $candidateRange.End -and $candidateRange.Start -le $existingRange.End
      if (-not $overlaps) { continue }
      $expectedOwnNetwork = switch ($candidateSubnet) {
        $settings['OP41_LAB_SUBNET'] { "$project-internal"; break }
        $settings['OP41_APP_SUBNET'] { "$project-app-loopback"; break }
        $settings['OP41_SEED_SUBNET'] { "$project-seed-loopback"; break }
      }
      if ($parts[0] -ne $expectedOwnNetwork -or $existingCidr -ne $candidateSubnet) { throw 'A requested lab subnet overlaps a different Docker network; refusing startup.' }
    }
  }
}

$defaultBackendContext = 'C:/tmp/pubsystem-gate7-retomada-07/.worktrees/op41-restore-rls-candidate/backend'
$defaultBackendImage = 'pubsystem-backend:op41-6d5bdf8e'
$defaultBackendImageId = 'sha256:b4a7b039662838670256712fcde694919d41129f6355d334874ec84b9a9508b8'
$defaultBackendRevision = '6d5bdf8ef825c4259339f47f88892bb2a5de9141'
$pinKeys = @('OP41_BACKEND_IMAGE', 'OP41_BACKEND_IMAGE_ID', 'OP41_BACKEND_REVISION')
$pinFieldCount = @($pinKeys | Where-Object { $settings.ContainsKey($_) }).Count
if ($pinFieldCount -eq 0) {
  if ($settings['OP41_BACKEND_CONTEXT'] -ne $defaultBackendContext) { throw 'Legacy Compose config is accepted only for the fixed 6d5bdf8e context.' }
  $configuredBackendImage = $defaultBackendImage
  $configuredBackendImageId = $defaultBackendImageId
  $configuredBackendRevision = $defaultBackendRevision
} elseif ($pinFieldCount -ne $pinKeys.Count) {
  throw 'Protected Compose config contains a partial backend candidate pin; refusing startup.'
} else {
  $configuredBackendImage = $settings['OP41_BACKEND_IMAGE']
  $configuredBackendImageId = $settings['OP41_BACKEND_IMAGE_ID']
  $configuredBackendRevision = $settings['OP41_BACKEND_REVISION']
}
$configuredBackendContext = $settings['OP41_BACKEND_CONTEXT']
if (-not $configuredBackendImage -or $configuredBackendImage -notmatch '^pubsystem-backend:op41-[a-z0-9-]+$' -or
    $configuredBackendImageId -notmatch '^sha256:[a-f0-9]{64}$' -or
    $configuredBackendRevision -notmatch '^[a-f0-9]{40}$') {
  throw 'Protected backend candidate pin is incomplete or invalid; refusing startup.'
}
$resolvedBackendContext = if ($BackendContext) { $BackendContext } else { $configuredBackendContext }
$resolvedBackendRevision = if ($BackendRevision) { $BackendRevision } else { $configuredBackendRevision }
$resolvedBackendImageId = if ($BackendImageId) { $BackendImageId } else { $configuredBackendImageId }
$resolvedBackendImage = if ($BackendImage) { $BackendImage } else { $configuredBackendImage }
if ([IO.Path]::GetFullPath($resolvedBackendContext).TrimEnd('\') -ne [IO.Path]::GetFullPath($configuredBackendContext).TrimEnd('\') -or
    $resolvedBackendRevision -ne $configuredBackendRevision -or
    $resolvedBackendImageId -ne $configuredBackendImageId -or
    $resolvedBackendImage -ne $configuredBackendImage) {
  throw 'Requested backend candidate pin differs from protected Compose config; refusing startup.'
}
$composeLines = Get-Content -LiteralPath (Join-Path $scriptRoot 'compose.yaml')
$expectedComposeImage = 'image: ${OP41_BACKEND_IMAGE:-pubsystem-backend:op41-6d5bdf8e}'
foreach ($serviceName in @('migrate', 'backend')) {
  $serviceStart = [Array]::IndexOf($composeLines, "  ${serviceName}:")
  if ($serviceStart -lt 0) { throw 'Compose backend candidate service is missing; refusing startup.' }
  $serviceImages = @()
  for ($lineIndex = $serviceStart + 1; $lineIndex -lt $composeLines.Count; $lineIndex++) {
    if ($composeLines[$lineIndex] -match '^  [a-zA-Z0-9_-]+:\s*$') { break }
    if ($composeLines[$lineIndex] -match '^\s+image:\s*') { $serviceImages += $composeLines[$lineIndex].Trim() }
  }
  if ($serviceImages.Count -ne 1 -or $serviceImages[0] -ne $expectedComposeImage) {
    throw 'Compose migration/backend services do not both use the protected candidate image variable; refusing startup.'
  }
}
if (-not (Test-Path -LiteralPath $resolvedBackendContext -PathType Container)) { throw 'Pinned backend source context is missing.' }
$sourceRevision = git -C $resolvedBackendContext rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $sourceRevision.Trim() -ne $resolvedBackendRevision) { throw 'Pinned backend source HEAD differs from protected candidate revision.' }
$backendContextRoot = git -C $resolvedBackendContext rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($resolvedBackendContext).TrimEnd('\') -ne [IO.Path]::GetFullPath((Join-Path $backendContextRoot.Trim() 'backend')).TrimEnd('\')) {
  throw 'Pinned backend context must be the backend directory of the requested Git checkout.'
}
$resolvedFrontendContext = $settings['OP41_FRONTEND_CONTEXT']
if (-not $resolvedFrontendContext -or -not (Test-Path -LiteralPath $resolvedFrontendContext -PathType Container)) { throw 'Pinned frontend source context is missing.' }
$frontendRevision = git -C $resolvedFrontendContext rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $frontendRevision.Trim() -ne $resolvedBackendRevision) { throw 'Pinned frontend source HEAD differs from protected candidate revision.' }
$frontendContextRoot = git -C $resolvedFrontendContext rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($resolvedFrontendContext).TrimEnd('\') -ne [IO.Path]::GetFullPath((Join-Path $frontendContextRoot.Trim() 'frontend')).TrimEnd('\')) {
  throw 'Pinned frontend context must be the frontend directory of the requested Git checkout.'
}

# Recheck the configured tag against its exact immutable image ID and revision.
$imageId = docker image inspect $resolvedBackendImage --format '{{.Id}}'
if ($LASTEXITCODE -ne 0) { throw 'Pinned backend candidate image is unavailable; refusing startup.' }
$imageLabels = docker image inspect $resolvedBackendImage --format '{{json .Config.Labels}}'
if ($LASTEXITCODE -ne 0) { throw 'Pinned backend candidate metadata is unavailable; refusing startup.' }
$labels = $imageLabels | ConvertFrom-Json
if ($imageId.Trim() -ne $resolvedBackendImageId -or $labels.'org.opencontainers.image.revision' -ne $resolvedBackendRevision) {
  throw 'Backend image identity differs from the protected immutable candidate pin; refusing startup.'
}

$expectedDatabase = 'pubsystem_op41_lab_v2'
if ($settings['OP41_LAB_DB_NAME'] -ne $expectedDatabase -or $settings['OP41_LAB_PG_HOST_PORT'] -notmatch '^\d{1,5}$') {
  throw 'Protected Compose config does not identify the expected synthetic database target; refusing startup.'
}

if ($SkipProvisioning) {
  # This mode must never create database resources, run migrations, seed users,
  # or update plan data. `start` only starts existing Compose containers.
  $postgresIds = @(docker compose @composeArgs ps -a -q postgres | Where-Object { $_ -match '^[0-9a-f]{12,64}$' })
  if ($LASTEXITCODE -ne 0 -or $postgresIds.Count -ne 1) { throw 'Skip-provisioning requires exactly one existing PostgreSQL container.' }
  $redisIds = @(docker compose @composeArgs ps -a -q redis | Where-Object { $_ -match '^[0-9a-f]{12,64}$' })
  if ($LASTEXITCODE -ne 0 -or $redisIds.Count -ne 1) { throw 'Skip-provisioning requires exactly one existing Redis container.' }

  foreach ($resource in @(
    @{ Name = "$project-pgdata"; Container = $postgresIds[0]; Destination = '/var/lib/postgresql/data' },
    @{ Name = "$project-redisdata"; Container = $redisIds[0]; Destination = '/data' }
  )) {
    $volumeName = docker volume inspect $resource.Name --format '{{.Name}}' 2>$null
    if ($LASTEXITCODE -ne 0 -or $volumeName.Trim() -cne $resource.Name) { throw 'Skip-provisioning requires the existing named database and Redis volumes.' }
    $mounts = docker inspect --format '{{range .Mounts}}{{.Name}}|{{.Destination}};{{end}}' $resource.Container 2>$null
    if ($LASTEXITCODE -ne 0 -or $mounts -notmatch ([regex]::Escape($resource.Name) + '\|' + [regex]::Escape($resource.Destination) + ';')) {
      throw 'Existing PostgreSQL/Redis container is not attached to its expected project volume.'
    }
  }

  docker compose @composeArgs start postgres redis
  if ($LASTEXITCODE -ne 0) { throw 'Existing PostgreSQL/Redis startup failed.' }
  $healthDeadline = [DateTime]::UtcNow.AddMinutes(3)
  do {
    $postgresHealth = docker inspect --format '{{.State.Health.Status}}' $postgresIds[0] 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL container health could not be verified.' }
    $redisHealth = docker inspect --format '{{.State.Health.Status}}' $redisIds[0] 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'Redis container health could not be verified.' }
    if ($postgresHealth.Trim() -eq 'healthy' -and $redisHealth.Trim() -eq 'healthy') { break }
    Start-Sleep -Seconds 3
  } while ([DateTime]::UtcNow -lt $healthDeadline)
  if ($postgresHealth.Trim() -ne 'healthy' -or $redisHealth.Trim() -ne 'healthy') { throw 'Existing PostgreSQL/Redis did not become healthy.' }

  $expectedPgBinding = "127.0.0.1:$($settings['OP41_LAB_PG_HOST_PORT'])"
  $pgBinding = docker compose @composeArgs port postgres 5432
  if ($LASTEXITCODE -ne 0 -or $pgBinding.Trim() -cne $expectedPgBinding) { throw 'PostgreSQL loopback binding differs from the protected synthetic config.' }
  $databaseIdentity = docker compose @composeArgs exec -T postgres psql -U postgres -d $expectedDatabase -Atqc 'SELECT current_database()'
  if ($LASTEXITCODE -ne 0 -or $databaseIdentity.Trim() -cne $expectedDatabase) { throw 'Existing PostgreSQL database identity differs from the protected synthetic target.' }
  $safeRoles = docker compose @composeArgs exec -T postgres psql -U postgres -d $expectedDatabase -Atqc "SELECT count(*) FROM pg_roles WHERE rolname IN ('pubsys_migrator','pubsys_app') AND rolsuper = false AND rolbypassrls = false"
  if ($LASTEXITCODE -ne 0 -or $safeRoles.Trim() -ne '2') { throw 'Existing database roles are not both NOBYPASSRLS.' }

  $migrationDirectory = Join-Path $resolvedBackendContext 'src/database/migrations'
  if (-not (Test-Path -LiteralPath $migrationDirectory -PathType Container)) { throw 'Pinned migration source inventory is missing.' }
  $expectedMigrationNames = @()
  foreach ($migrationFile in @(Get-ChildItem -LiteralPath $migrationDirectory -Recurse -File -Filter '*.ts')) {
    $migrationSource = [IO.File]::ReadAllText($migrationFile.FullName)
    $classNames = [regex]::Matches($migrationSource, '(?m)^\s*export\s+class\s+([A-Za-z_$][A-Za-z0-9_$]*)')
    if ($classNames.Count -ne 1) { throw 'Pinned migration source has an ambiguous TypeORM migration class inventory.' }
    $expectedMigrationNames += $classNames[0].Groups[1].Value
  }
  if ($expectedMigrationNames.Count -eq 0 -or @($expectedMigrationNames | Select-Object -Unique).Count -ne $expectedMigrationNames.Count) {
    throw 'Pinned TypeORM migration inventory is empty or contains duplicate names.'
  }
  $migrationCount = docker compose @composeArgs exec -T postgres psql -U postgres -d $expectedDatabase -Atqc 'SELECT count(*) FROM public.migrations'
  if ($LASTEXITCODE -ne 0 -or $migrationCount.Trim() -notmatch '^\d+$') { throw 'Existing TypeORM migration count could not be verified.' }
  $appliedMigrationNamesText = docker compose @composeArgs exec -T postgres psql -U postgres -d $expectedDatabase -Atqc 'SELECT name FROM public.migrations ORDER BY name'
  if ($LASTEXITCODE -ne 0) { throw 'Existing TypeORM migration history could not be read.' }
  $appliedMigrationNames = @($appliedMigrationNamesText -split '\r?\n' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
  $expectedSorted = @($expectedMigrationNames | Sort-Object -CaseSensitive)
  $appliedSorted = @($appliedMigrationNames | Sort-Object -CaseSensitive)
  if ([int]$migrationCount.Trim() -ne $expectedSorted.Count -or $appliedSorted.Count -ne $expectedSorted.Count -or
      ($appliedSorted -join "`n") -cne ($expectedSorted -join "`n")) {
    throw 'Existing migration history differs from the pinned source; compatibility review is required before migration or backend start.'
  }
  $activeProviderCredentialCount = docker compose @composeArgs exec -T postgres psql -U postgres -d $expectedDatabase -Atqc 'SELECT count(*) FROM public.payment_configs WHERE gateway = ''mercado_pago'' AND enabled = true AND "accessToken" IS NOT NULL AND length(btrim("accessToken")) > 0'
  if ($LASTEXITCODE -ne 0 -or $activeProviderCredentialCount.Trim() -notmatch '^\d+$') { throw 'Skip-provisioning could not verify whether the synthetic provider scheduler is safe to start.' }
  if ([int]$activeProviderCredentialCount.Trim() -gt 0) { throw 'Skip-provisioning refuses an enabled Mercado Pago credential because the natural reconciliation scheduler could call the provider.' }

  docker compose @composeArgs up -d --no-deps backend
  if ($LASTEXITCODE -ne 0) { throw 'Candidate backend startup without provisioning failed.' }
  $backendPortLine = $current | Where-Object { $_ -like 'OP41_LAB_BACKEND_HOST_PORT=*' } | Select-Object -First 1
  if (-not $backendPortLine -or $backendPortLine.Substring('OP41_LAB_BACKEND_HOST_PORT='.Length) -notmatch '^\d{1,5}$') {
    throw 'Protected backend loopback port is missing or invalid.'
  }
  $backendPort = [int]$backendPortLine.Substring('OP41_LAB_BACKEND_HOST_PORT='.Length)
  if ($backendPort -lt 1 -or $backendPort -gt 65535) { throw 'Protected backend loopback port is outside the valid range.' }
  $backendBinding = docker compose @composeArgs port backend 3000
  if ($LASTEXITCODE -ne 0 -or $backendBinding.Trim() -cne "127.0.0.1:$backendPort") {
    throw 'Candidate backend port is not published on the protected loopback address.'
  }
  $deadline = [DateTime]::UtcNow.AddMinutes(4)
  $response = $null
  do {
    try {
      $response = Invoke-WebRequest -Uri "http://127.0.0.1:$backendPort/health/ready" -TimeoutSec 5 -SkipHttpErrorCheck
      if ($response.StatusCode -eq 200) { break }
    } catch { }
    Start-Sleep -Seconds 3
  } while ([DateTime]::UtcNow -lt $deadline)
  if (-not $response -or $response.StatusCode -ne 200) { throw 'Backend readiness did not return HTTP 200; provisioning remained skipped.' }
  Write-Output "Skip-provisioning PASS: database=$expectedDatabase; migrations=$($appliedSorted.Count); backend readiness=HTTP $($response.StatusCode); no migration, seed, or plan mutation executed."
  return
}

$seedEnvPath = Join-Path $SecretDirectory 'seed.env'
$seedEnvironment = @{}
foreach ($line in Get-Content -LiteralPath $seedEnvPath) {
  if ($line -match '^([A-Z0-9_]+)=(.*)$') { $seedEnvironment[$matches[1]] = $matches[2] }
}
if ($seedEnvironment['DB_HOST'] -ne '127.0.0.1' -or
    $seedEnvironment['DB_PORT'] -ne $settings['OP41_LAB_PG_HOST_PORT'] -or
    $seedEnvironment['DB_USER'] -ne 'pubsys_migrator' -or
    $seedEnvironment['DB_DATABASE'] -ne $expectedDatabase) {
  throw 'Protected seed target does not match this synthetic Compose project; refusing startup.'
}

docker compose @composeArgs up -d postgres redis
if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL/Redis startup failed.' }
docker compose @composeArgs run --rm migrate
if ($LASTEXITCODE -ne 0) { throw 'Official backend migration bootstrap failed.' }
docker compose @composeArgs up -d backend
if ($LASTEXITCODE -ne 0) { throw 'Backend startup failed.' }

$backendPortLine = $current | Where-Object { $_ -like 'OP41_LAB_BACKEND_HOST_PORT=*' } | Select-Object -First 1
$backendPort = [int]$backendPortLine.Substring('OP41_LAB_BACKEND_HOST_PORT='.Length)
$deadline = [DateTime]::UtcNow.AddMinutes(4)
do {
  try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:$backendPort/health/ready" -TimeoutSec 5 -SkipHttpErrorCheck
    if ($response.StatusCode -eq 200) { break }
  } catch { }
  Start-Sleep -Seconds 3
} while ([DateTime]::UtcNow -lt $deadline)
if (-not $response -or $response.StatusCode -ne 200) { throw 'Backend readiness did not return HTTP 200; frontend and seed are withheld.' }

$expectedPgBinding = "127.0.0.1:$($settings['OP41_LAB_PG_HOST_PORT'])"
$pgBinding = docker compose @composeArgs port postgres 5432
if ($LASTEXITCODE -ne 0 -or $pgBinding.Trim() -ne $expectedPgBinding) {
  throw 'PostgreSQL loopback binding does not match the protected seed target; refusing seed.'
}
$databaseIdentity = docker compose @composeArgs exec -T postgres psql -U postgres -d $expectedDatabase -Atqc 'SELECT current_database()'
if ($LASTEXITCODE -ne 0 -or $databaseIdentity.Trim() -ne $expectedDatabase) {
  throw 'PostgreSQL container database identity does not match the protected seed target; refusing seed.'
}

$backendContext = $resolvedBackendContext
$seedProcess = Start-Process -FilePath (Join-Path $backendContext 'node_modules/.bin/ts-node.cmd') -ArgumentList 'scripts/seed-e2e.ts' -WorkingDirectory $backendContext -NoNewWindow -PassThru -Wait -RedirectStandardOutput (Join-Path $SecretDirectory 'seed.stdout.log') -RedirectStandardError (Join-Path $SecretDirectory 'seed.stderr.log') -Environment $seedEnvironment
if ($seedProcess.ExitCode -ne 0) { throw 'Official E2E persona provisioner failed; inspect protected seed logs.' }

$compose = (Join-Path $scriptRoot 'compose.yaml')
$databaseGuard = "SELECT CASE WHEN current_database() = 'pubsystem_op41_lab_v2' THEN 1 ELSE 0 END"
$databaseIsLab = docker compose --env-file $composeEnv -f $compose exec -T postgres psql -U postgres -d pubsystem_op41_lab_v2 -Atqc $databaseGuard
if ($LASTEXITCODE -ne 0 -or $databaseIsLab.Trim() -ne '1') { throw 'Synthetic database identity check failed; plan adjustment refused.' }
$roleGuard = "SELECT count(*) FROM pg_roles WHERE rolname IN ('pubsys_migrator','pubsys_app') AND rolsuper = false AND rolbypassrls = false"
$safeRoles = docker compose --env-file $composeEnv -f $compose exec -T postgres psql -U postgres -d pubsystem_op41_lab_v2 -Atqc $roleGuard
if ($LASTEXITCODE -ne 0 -or $safeRoles.Trim() -ne '2') { throw 'Database roles are not both NOBYPASSRLS; plan adjustment refused.' }
$planCountQuery = "SELECT count(*) FROM public.plans WHERE code = 'BASIC'"
$planCountBefore = docker compose --env-file $composeEnv -f $compose exec -T postgres psql -U postgres -d pubsystem_op41_lab_v2 -Atqc $planCountQuery
if ($LASTEXITCODE -ne 0 -or $planCountBefore.Trim() -ne '1') { throw 'Expected exactly one BASIC plan row; adjustment refused.' }
$updatePlan = 'UPDATE public.plans SET "priceMonthly" = 59 WHERE code = ''BASIC'''
docker compose --env-file $composeEnv -f $compose exec -T postgres psql -U postgres -d pubsystem_op41_lab_v2 -c $updatePlan
if ($LASTEXITCODE -ne 0) { throw 'Synthetic BASIC monthly plan price update failed.' }
$planCountAfter = docker compose --env-file $composeEnv -f $compose exec -T postgres psql -U postgres -d pubsystem_op41_lab_v2 -Atqc $planCountQuery
if ($LASTEXITCODE -ne 0 -or $planCountAfter.Trim() -ne '1') { throw 'BASIC plan row count changed unexpectedly.' }
$planPriceCheck = 'SELECT CASE WHEN "priceMonthly" = 59 THEN ''match'' ELSE ''mismatch'' END FROM public.plans WHERE code = ''BASIC'''
$planPriceState = docker compose --env-file $composeEnv -f $compose exec -T postgres psql -U postgres -d pubsystem_op41_lab_v2 -Atqc $planPriceCheck
if ($LASTEXITCODE -ne 0 -or $planPriceState.Trim() -ne 'match') { throw 'BASIC monthly plan amount did not match the approved R$59 lab fixture.' }

Write-Output "Backend readiness: HTTP $($response.StatusCode) at loopback."
Write-Output 'Official E2E provisioner created synthetic SUPER_ADMIN, ADMIN, and helper users.'
Write-Output "Synthetic DB=$($settings['OP41_LAB_DB_NAME']); BASIC row count before=$($planCountBefore.Trim()), after=$($planCountAfter.Trim()); monthly price matches the approved R$59 fixture."
Write-Output 'The frontend remains a separate post-readiness action.'
