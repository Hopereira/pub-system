[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$launcherPath = Join-Path $PSScriptRoot 'Start-Op41Lab.ps1'
$launcherText = [IO.File]::ReadAllText($launcherPath)
$tokens = $null
$parseErrors = $null
$launcherAst = [System.Management.Automation.Language.Parser]::ParseFile($launcherPath, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count -gt 0) { throw 'Start-Op41Lab.ps1 did not parse.' }
$skipBranch = $launcherAst.FindAll({
  param($node)
  $node -is [System.Management.Automation.Language.IfStatementAst] -and
    $node.Extent.Text.StartsWith('if ($SkipProvisioning)', [StringComparison]::Ordinal)
}, $true) | Select-Object -First 1
if (-not $skipBranch) { throw 'Explicit SkipProvisioning branch was not found.' }
$skipBranchText = $skipBranch.Extent.Text

# Normal startup must retain migration, persona provisioning, and the guarded plan fixture.
$migrationRunIndex = $launcherText.IndexOf('docker compose @composeArgs run --rm migrate', [StringComparison]::Ordinal)
$seedIndex = $launcherText.IndexOf("scripts/seed-e2e.ts", [StringComparison]::Ordinal)
$basicGuardIndex = $launcherText.IndexOf('.Trim() -ne ''1''', [StringComparison]::Ordinal)
$priceUpdateIndex = $launcherText.IndexOf('UPDATE public.plans SET', [StringComparison]::Ordinal)
if ($migrationRunIndex -lt 0 -or $seedIndex -lt 0 -or $basicGuardIndex -lt 0 -or $priceUpdateIndex -lt 0 -or
    $basicGuardIndex -ge $priceUpdateIndex -or $skipBranchText.Contains('seed-e2e.ts') -or
    $skipBranchText.Contains('UPDATE public.plans')) {
  throw 'Default provisioning path is missing its existing guards or leaked into skip mode.'
}

$fixtureRoot = Join-Path ([IO.Path]::GetTempPath()) ('op41-start-skip-fixture-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $fixtureRoot | Out-Null
try {
  $backendContext = Join-Path $fixtureRoot 'backend'
  $migrationDirectory = Join-Path $backendContext 'src/database/migrations'
  New-Item -ItemType Directory -Path $migrationDirectory -Force | Out-Null
  [IO.File]::WriteAllText((Join-Path $migrationDirectory '1000000000000-First.ts'), 'export class FirstMigration1000000000000 {}')
  [IO.File]::WriteAllText((Join-Path $migrationDirectory '1000000000001-Second.ts'), 'export class SecondMigration1000000000001 {}')

  $global:Op41DockerCalls = [Collections.Generic.List[string]]::new()
  $global:Op41AppliedNames = @('FirstMigration1000000000000', 'SecondMigration1000000000001')
  $global:Op41ActiveProviderCount = 0
  function docker {
    $argv = @($args | ForEach-Object { [string]$_ })
    $joined = $argv -join ' '
    [void]$global:Op41DockerCalls.Add($joined)
    $global:LASTEXITCODE = 0
    if ($joined -match 'compose .* ps -a -q postgres$') { return ('a' * 64) }
    if ($joined -match 'compose .* ps -a -q redis$') { return ('b' * 64) }
    if ($argv[0] -eq 'volume' -and $argv[1] -eq 'inspect') { return $argv[2] }
    if ($argv[0] -eq 'inspect' -and $joined -match '\.State\.Health\.Status') { return 'healthy' }
    if ($argv[0] -eq 'inspect' -and $joined -match '\.Mounts') {
      if ($argv[-1] -eq ('a' * 64)) { return 'op41-lab-v2-0123456789-pgdata|/var/lib/postgresql/data;' }
      return 'op41-lab-v2-0123456789-redisdata|/data;'
    }
    if ($joined -match 'compose .* port postgres 5432$') { return '127.0.0.1:55493' }
    if ($joined -match 'compose .* port backend 3000$') { return '127.0.0.1:3000' }
    if ($joined -match 'SELECT current_database\(\)') { return 'pubsystem_op41_lab_v2' }
    if ($joined -match 'FROM pg_roles') { return '2' }
    if ($joined -match 'SELECT count\(\*\) FROM public\.migrations') { return ([string]$global:Op41AppliedNames.Count) }
    if ($joined -match 'SELECT name FROM public\.migrations ORDER BY name') { return ($global:Op41AppliedNames -join "`n") }
    if ($joined -match 'FROM public\.payment_configs') { return ([string]$global:Op41ActiveProviderCount) }
    return ''
  }
  function Invoke-WebRequest { param([string]$Uri, [int]$TimeoutSec, [switch]$SkipHttpErrorCheck) [pscustomobject]@{ StatusCode = 200 } }
  function Start-Sleep { param([int]$Seconds) }

  function Invoke-SkipFixture([string]$SkipText, [string]$BackendPath) {
    $SkipProvisioning = $true
    $composeArgs = @('--env-file', 'fixture-compose.env', '-f', 'fixture-compose.yaml')
    $expectedDatabase = 'pubsystem_op41_lab_v2'
    $settings = @{ OP41_LAB_PG_HOST_PORT = '55493' }
    $project = 'op41-lab-v2-0123456789'
    $resolvedBackendContext = $BackendPath
    $SecretDirectory = $fixtureRoot
    $current = @('OP41_LAB_BACKEND_HOST_PORT=3000', 'OP41_LAB_PG_HOST_PORT=55493')
    Invoke-Expression $SkipText
  }

  $global:Op41DockerCalls.Clear()
  $passOutput = Invoke-SkipFixture $skipBranchText $backendContext | Out-String
  if ($passOutput -notmatch 'Skip-provisioning PASS' -or $passOutput.Contains('seed-e2e') -or $passOutput.Contains('UPDATE public.plans')) {
    throw 'Skip mode fixture did not complete cleanly without seed or plan update.'
  }
  if (@($global:Op41DockerCalls | Where-Object { $_ -match '\bmigrate\b|seed-e2e|UPDATE public\.plans' }).Count -ne 0) {
    throw 'Skip mode issued migration, seed, or plan-mutation command.'
  }
  if (@($global:Op41DockerCalls | Where-Object { $_ -match 'compose .* start postgres redis' }).Count -ne 1 -or
      @($global:Op41DockerCalls | Where-Object { $_ -match 'compose .* up -d --no-deps backend' }).Count -ne 1) {
    throw 'Skip mode did not use existing services then start only the backend.'
  }
  if (@($global:Op41DockerCalls | Where-Object { $_ -match 'compose .* up -d postgres redis|compose .* run --rm migrate|seed-e2e|UPDATE public\.plans' }).Count -ne 0) {
    throw 'Skip mode attempted to create/start databases, migrate, seed, or update plans.'
  }

  $global:Op41DockerCalls.Clear()
  $global:Op41AppliedNames = @('FirstMigration1000000000000')
  $mismatchRejected = $false
  try { Invoke-SkipFixture $skipBranchText $backendContext | Out-Null } catch { $mismatchRejected = $_.Exception.Message -match 'migration history differs' }
  if (-not $mismatchRejected) { throw 'Skip mode did not reject a migration delta.' }
  if (@($global:Op41DockerCalls | Where-Object { $_ -match 'compose up .*backend|\bmigrate\b|seed-e2e|UPDATE public\.plans' }).Count -ne 0) {
    throw 'Migration mismatch reached backend startup or a mutation command.'
  }

  $global:Op41DockerCalls.Clear()
  $global:Op41AppliedNames = @('FirstMigration1000000000000', 'SecondMigration1000000000001')
  $global:Op41ActiveProviderCount = 1
  $providerRejected = $false
  try { Invoke-SkipFixture $skipBranchText $backendContext | Out-Null } catch { $providerRejected = $_.Exception.Message -match 'refuses an enabled Mercado Pago credential' }
  if (-not $providerRejected) { throw 'Skip mode did not fail closed when a provider credential is enabled.' }
  if (@($global:Op41DockerCalls | Where-Object { $_ -match 'compose up .*backend|\bmigrate\b|seed-e2e|UPDATE public\.plans' }).Count -ne 0) {
    throw 'Provider credential presence reached backend startup.'
  }

  'START_OP41_SKIP_PARSER=PASS'
  'SKIP_FIXTURE_CURRENT_DB=PASS'
  'SKIP_FIXTURE_NO_MIGRATE_SEED_OR_PLAN_UPDATE=PASS'
  'SKIP_FIXTURE_MIGRATION_DELTA_FAILS_CLOSED=PASS'
  'SKIP_FIXTURE_ACTIVE_PROVIDER_CONFIG_FAILS_CLOSED=PASS'
  'DEFAULT_PROVISIONING_SEED_AND_PLAN_GUARDS=PRESERVED'
} finally {
  Remove-Item -LiteralPath $fixtureRoot -Recurse -Force
  Remove-Item Function:\docker -ErrorAction SilentlyContinue
  Remove-Item Function:\Invoke-WebRequest -ErrorAction SilentlyContinue
  Remove-Item Function:\Start-Sleep -ErrorAction SilentlyContinue
  Remove-Variable Op41DockerCalls, Op41AppliedNames, Op41ActiveProviderCount -Scope Global -ErrorAction SilentlyContinue
}
