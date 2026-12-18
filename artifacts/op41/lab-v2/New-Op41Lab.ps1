[CmdletBinding()]
param(
  [string]$SecretRoot = (Join-Path $env:TEMP 'pubsystem-op41-lab-v2'),
  [string]$BackendContext = 'C:/tmp/pubsystem-gate7-retomada-07/.worktrees/op41-restore-rls-candidate/backend',
  [string]$FrontendContext = 'C:/tmp/pubsystem-gate7-retomada-07/.worktrees/op41-restore-rls-candidate/frontend',
  [ValidatePattern('^[a-f0-9]{40}$')][string]$BackendRevision = '6d5bdf8ef825c4259339f47f88892bb2a5de9141',
  [ValidatePattern('^sha256:[a-f0-9]{64}$')][string]$BackendImageId = 'sha256:b4a7b039662838670256712fcde694919d41129f6355d334874ec84b9a9508b8',
  [ValidatePattern('^pubsystem-backend:op41-[a-z0-9-]+$')][string]$BackendImage = 'pubsystem-backend:op41-6d5bdf8e',
  [ValidateRange(1024,65535)][int]$PostgresHostPort = 55493,
  [ValidateRange(1024,65535)][int]$BackendHostPort = 3000,
  [ValidateRange(1024,65535)][int]$FrontendHostPort = 3012,
  [ValidateRange(1024,65535)][int]$ProxyPort = 3443,
  [string]$FrontendOrigin,
  [ValidatePattern('^10\.249\.\d{1,3}\.0/24$')][string]$LabSubnet = '10.249.41.0/24',
  [ValidatePattern('^10\.249\.\d{1,3}\.0/24$')][string]$AppSubnet = '10.249.42.0/24',
  [ValidatePattern('^10\.249\.\d{1,3}\.0/24$')][string]$SeedSubnet = '10.249.43.0/24'
)

$ErrorActionPreference = 'Stop'
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $scriptRoot 'Op41LabProxyConfig.ps1')
$projectId = 'op41-lab-v2-' + [Guid]::NewGuid().ToString('N').Substring(0, 10)
$secretDir = Join-Path $SecretRoot $projectId

function Test-LoopbackPortFree([int]$Port) {
  $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Port)
  try { $listener.Start(); return $true } catch { return $false } finally { $listener.Stop() }
}

if (-not (Test-Path -LiteralPath $BackendContext -PathType Container)) { throw 'Backend context missing.' }
if (-not (Test-Path -LiteralPath $FrontendContext -PathType Container)) { throw 'Frontend context missing.' }
if (-not (Test-Path -LiteralPath (Join-Path $BackendContext 'src/run-migrations.ts'))) { throw 'Backend source context is not the expected project.' }
if (-not (Test-Path -LiteralPath (Join-Path $BackendContext 'scripts/seed-e2e.ts'))) { throw 'Official E2E provisioner missing.' }
$sourceRevision = git -C $BackendContext rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $sourceRevision.Trim() -ne $BackendRevision) { throw 'Backend context HEAD differs from the requested immutable candidate revision.' }
$backendContextRoot = git -C $BackendContext rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($BackendContext).TrimEnd('\') -ne [IO.Path]::GetFullPath((Join-Path $backendContextRoot.Trim() 'backend')).TrimEnd('\')) {
  throw 'Backend context must be the backend directory of the Git checkout at the requested revision.'
}
$frontendRevision = git -C $FrontendContext rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $frontendRevision.Trim() -ne $BackendRevision) { throw 'Frontend context HEAD differs from the requested immutable candidate revision.' }
$frontendContextRoot = git -C $FrontendContext rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($FrontendContext).TrimEnd('\') -ne [IO.Path]::GetFullPath((Join-Path $frontendContextRoot.Trim() 'frontend')).TrimEnd('\')) {
  throw 'Frontend context must be the frontend directory of the Git checkout at the requested revision.'
}
$subnets = @($LabSubnet, $AppSubnet, $SeedSubnet)
if (@($subnets | Select-Object -Unique).Count -ne 3) { throw 'Lab network subnets must be distinct.' }
$subnetOctets = foreach ($subnet in $subnets) {
  $octet = [int]([regex]::Match($subnet, '^10\.249\.(\d{1,3})\.0/24$').Groups[1].Value)
  if ($octet -lt 0 -or $octet -gt 255) { throw 'Lab network subnet is outside the permitted private range.' }
  $octet
}
$hostPorts = @($PostgresHostPort, $BackendHostPort, $FrontendHostPort, $ProxyPort)
if (@($hostPorts | Select-Object -Unique).Count -ne $hostPorts.Count) { throw 'Host ports must be unique within this lab.' }
foreach ($hostPort in $hostPorts) {
  if (-not (Test-LoopbackPortFree $hostPort)) { throw "Requested lab loopback port $hostPort is occupied; refusing config generation." }
}
$FrontendOrigin = Resolve-Op41LabFrontendOrigin -ProxyPort $ProxyPort -FrontendOrigin $FrontendOrigin

$imageId = docker image inspect $BackendImage --format '{{.Id}}'
if ($LASTEXITCODE -ne 0) { throw 'Candidate backend image is unavailable.' }
$imageLabels = docker image inspect $BackendImage --format '{{json .Config.Labels}}'
if ($LASTEXITCODE -ne 0) { throw 'Candidate backend image labels are unavailable.' }
$labels = $imageLabels | ConvertFrom-Json
if ($imageId.Trim() -ne $BackendImageId -or $labels.'org.opencontainers.image.revision' -ne $BackendRevision) { throw 'Candidate backend image identity differs from the requested immutable revision and image ID.' }

New-Item -ItemType Directory -Path $secretDir -Force | Out-Null
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = [System.Security.AccessControl.DirectorySecurity]::new()
$acl.SetOwner($sid)
$acl.SetAccessRuleProtection($true, $false)
foreach ($principal in @($sid, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) {
  $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($principal, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
  [void]$acl.AddAccessRule($rule)
}
Set-Acl -LiteralPath $secretDir -AclObject $acl

function New-RandomHex([int]$Bytes = 48) {
  $buffer = [byte[]]::new($Bytes)
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
  return [Convert]::ToHexString($buffer).ToLowerInvariant()
}

function Write-ProtectedFile([string]$Path, [string]$Contents) {
  [IO.File]::WriteAllText($Path, $Contents, [Text.UTF8Encoding]::new($false))
  Set-Acl -LiteralPath $Path -AclObject $acl
}

$bootstrapPassword = New-RandomHex
$migratorPassword = New-RandomHex
$appPassword = New-RandomHex
$jwtSecret = New-RandomHex 64
$publicComandaTokenSecret = New-RandomHex 64
$superPassword = New-RandomHex
$adminPassword = New-RandomHex
$tenantSlug = 'op41-lab-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
$suffix = [Guid]::NewGuid().ToString('N').Substring(0, 8)
$superEmail = "super-$suffix@example.invalid"
$adminEmail = "admin-$suffix@example.invalid"
$roleCredentials = @{
  E2E_TENANT_SLUG = $tenantSlug
  E2E_SUPERADMIN_EMAIL = $superEmail
  E2E_SUPERADMIN_PASSWORD = $superPassword
  E2E_ADMIN_EMAIL = $adminEmail
  E2E_ADMIN_PASSWORD = $adminPassword
  E2E_GARCOM_EMAIL = "garcom-$suffix@example.invalid"
  E2E_GARCOM_PASSWORD = New-RandomHex
  E2E_CAIXA_EMAIL = "caixa-$suffix@example.invalid"
  E2E_CAIXA_PASSWORD = New-RandomHex
  E2E_COZINHEIRO_EMAIL = "cozinha-$suffix@example.invalid"
  E2E_COZINHEIRO_PASSWORD = New-RandomHex
}

foreach ($entry in @(
  @{ Name = 'pg_bootstrap_password'; Value = $bootstrapPassword },
  @{ Name = 'pg_migrator_password'; Value = $migratorPassword },
  @{ Name = 'pg_app_password'; Value = $appPassword }
)) { Write-ProtectedFile (Join-Path $secretDir $entry.Name) ($entry.Value + "`n") }

$postgresEnv = @"
POSTGRES_USER=postgres
POSTGRES_DB=pubsystem_op41_lab_v2
POSTGRES_PASSWORD_FILE=/run/secrets/pg_bootstrap_password
OP41_LAB_MIGRATOR_PASSWORD=$migratorPassword
OP41_LAB_APP_PASSWORD=$appPassword
PGDATA=/var/lib/postgresql/data/pgdata
"@
$migrationEnv = @"
NODE_ENV=production
DB_HOST=postgres
DB_PORT=5432
DB_USER=pubsys_migrator
DB_PASSWORD=$migratorPassword
DB_DATABASE=pubsystem_op41_lab_v2
DB_SSL=false
DB_BOOTSTRAP_CONFIRM=postgres:5432/pubsystem_op41_lab_v2
JWT_SECRET=$jwtSecret
FRONTEND_URL=$FrontendOrigin
REDIS_HOST=redis
REDIS_PORT=6379
EMAIL_ENABLED=false
ENABLE_SETUP=false
RLS_ENABLED=true
TENANT_RECOVERY_APP_ROLE=pubsys_app
"@
$backendEnv = @"
NODE_ENV=production
DB_HOST=postgres
DB_PORT=5432
DB_USER=pubsys_app
DB_PASSWORD=$appPassword
DB_DATABASE=pubsystem_op41_lab_v2
DB_SSL=false
JWT_SECRET=$jwtSecret
PUBLIC_COMANDA_TOKEN_SECRET=$publicComandaTokenSecret
FRONTEND_URL=$FrontendOrigin
REDIS_HOST=redis
REDIS_PORT=6379
EMAIL_ENABLED=false
ENABLE_SETUP=false
RLS_ENABLED=true
LOG_DIR=/app/logs
"@
Write-ProtectedFile (Join-Path $secretDir 'postgres.env') $postgresEnv
Write-ProtectedFile (Join-Path $secretDir 'migration.env') $migrationEnv
Write-ProtectedFile (Join-Path $secretDir 'backend.env') $backendEnv
$roleEnv = ($roleCredentials.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join "`n"
Write-ProtectedFile (Join-Path $secretDir 'seed.env') ($roleEnv + "`nDB_HOST=127.0.0.1`nDB_PORT=$PostgresHostPort`nDB_USER=pubsys_migrator`nDB_PASSWORD=$migratorPassword`nDB_DATABASE=pubsystem_op41_lab_v2`n")
Write-ProtectedFile (Join-Path $secretDir 'credentials.txt') "SUPER_ADMIN_EMAIL=$superEmail`nSUPER_ADMIN_PASSWORD=$superPassword`nADMIN_EMAIL=$adminEmail`nADMIN_PASSWORD=$adminPassword`nTENANT_SLUG=$tenantSlug`n"

$composeEnv = @"
OP41_LAB_PROJECT=$projectId
OP41_LAB_DB_NAME=pubsystem_op41_lab_v2
OP41_LAB_SECRET_DIR=$($secretDir.Replace('\','/'))
OP41_LAB_PG_HOST_PORT=$PostgresHostPort
OP41_LAB_BACKEND_HOST_PORT=$BackendHostPort
OP41_LAB_FRONTEND_HOST_PORT=$FrontendHostPort
OP41_LAB_PROXY_HOST_PORT=$ProxyPort
OP41_LAB_FRONTEND_ORIGIN=$FrontendOrigin
OP41_BACKEND_CONTEXT=$($BackendContext.Replace('\','/'))
OP41_FRONTEND_CONTEXT=$($FrontendContext.Replace('\','/'))
OP41_BACKEND_IMAGE=$BackendImage
OP41_BACKEND_IMAGE_ID=$BackendImageId
OP41_BACKEND_REVISION=$BackendRevision
OP41_LAB_SUBNET=$LabSubnet
OP41_APP_SUBNET=$AppSubnet
OP41_SEED_SUBNET=$SeedSubnet
"@
Write-ProtectedFile (Join-Path $secretDir 'compose.env') $composeEnv

Write-Output "Prepared isolated Op41 lab manifest at $scriptRoot"
Write-Output "Project: $projectId"
Write-Output "Protected runtime configuration directory: $secretDir"
Write-Output 'No containers or volumes were started or changed.'
