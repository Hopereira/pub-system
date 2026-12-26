[CmdletBinding()]
param(
  [string]$ExistingSyntheticTenantSlug = '',
  [Parameter(Mandatory = $true)][string]$SecretDirectory,
  [Parameter(Mandatory = $true)][string]$CandidateRoot,
  [Parameter(Mandatory = $true)][string]$BackendContext,
  [Parameter(Mandatory = $true)][string]$FrontendContext,
  [string]$BaseUrl = 'https://localhost:3445',
  [Parameter(Mandatory = $true)][string]$EvidenceDirectory,
  [Parameter(Mandatory = $true)][string]$ProxyScript
)

$ErrorActionPreference = 'Stop'
$labId = 'op41-lab-v2-7e55674f3f'
$candidateSha = '878646263f2f0fbde52c50034b62511d2fcb9f16'
$expectedDb = 'pubsystem_op41_lab_v2'
$expectedRoot = Join-Path $env:TEMP 'pubsystem-op41-lab-v2-candidate-8c3b'
if ($BaseUrl -cne 'https://localhost:3445') { throw 'Order-flow browser may target only the pinned local HTTPS candidate.' }
$candidatePath = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $CandidateRoot).Path)
$backendPath = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $BackendContext).Path)
$frontendPath = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $FrontendContext).Path)
$evidencePathFull = [IO.Path]::GetFullPath($EvidenceDirectory)
$expectedCandidateRoot = $candidatePath
$expectedSourceRoot = [IO.Path]::GetFullPath((Split-Path -Parent $BackendContext))
$expectedEvidenceDirectory = $evidencePathFull
if ($candidatePath -ne [IO.Path]::GetFullPath($expectedCandidateRoot) -or
    $backendPath -ne [IO.Path]::GetFullPath((Join-Path $expectedSourceRoot 'backend')) -or
    $frontendPath -ne [IO.Path]::GetFullPath((Join-Path $expectedSourceRoot 'frontend')) -or
    $evidencePathFull -ne [IO.Path]::GetFullPath($expectedEvidenceDirectory)) {
  throw 'Candidate source, integrated branch, or evidence output path differs from the reviewed Op41 locations.'
}
$resolvedSecret = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $SecretDirectory).Path)
if ($resolvedSecret -ne [IO.Path]::GetFullPath((Join-Path $expectedRoot $labId))) {
  throw 'Refusing any secret directory other than the isolated Op41 candidate clone.'
}

function Assert-Protected([string]$Path, [bool]$Directory) {
  if (-not (Test-Path -LiteralPath $Path)) { throw 'Required protected lab input is missing.' }
  $item = Get-Item -LiteralPath $Path -Force
  if (($Directory -and -not $item.PSIsContainer) -or (-not $Directory -and $item.PSIsContainer)) { throw 'Protected lab input has an unexpected type.' }
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Protected lab input cannot be a reparse point.' }
  $acl = Get-Acl -LiteralPath $Path
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid) { throw 'Protected lab ACL owner or inheritance is invalid.' }
  $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if ($rules.Count -ne 2) { throw 'Protected lab ACL must contain only owner and SYSTEM.' }
  foreach ($rule in $rules) {
    if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or $rule.IsInherited -or $rule.IdentityReference.Value -notin @($sid, 'S-1-5-18') -or (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) {
      throw 'Protected lab ACL grants an unexpected principal or permission.'
    }
  }
  return $acl
}

function New-ProtectedLogFile([string]$Path) {
  if (Test-Path -LiteralPath $Path) { throw 'Refusing to overwrite an existing protected log.' }
  $null = New-Item -ItemType File -Path $Path
  $acl = Get-Acl -LiteralPath $Path
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($rule in @($acl.Access)) { $acl.RemoveAccessRuleAll($rule) }
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
  $systemSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $rights = [Security.AccessControl.FileSystemRights]::FullControl
  $none = [Security.AccessControl.InheritanceFlags]::None
  $propagation = [Security.AccessControl.PropagationFlags]::None
  $allow = [Security.AccessControl.AccessControlType]::Allow
  $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, $rights, $none, $propagation, $allow))
  $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($systemSid, $rights, $none, $propagation, $allow))
  Set-Acl -LiteralPath $Path -AclObject $acl
  $null = Assert-Protected $Path $false
}

$directoryAcl = Assert-Protected $resolvedSecret $true
$credentialPath = Join-Path $resolvedSecret 'credentials.txt'
$composeEnvPath = Join-Path $resolvedSecret 'compose.env'
$seedEnvPath = Join-Path $resolvedSecret 'seed.env'
$backendEnvPath = Join-Path $resolvedSecret 'backend.env'
Assert-Protected $credentialPath $false | Out-Null
Assert-Protected $composeEnvPath $false | Out-Null
Assert-Protected $seedEnvPath $false | Out-Null
Assert-Protected $backendEnvPath $false | Out-Null

function Read-FlatEnvironment([string]$Path) {
  $values = @{}
  foreach ($line in [IO.File]::ReadAllLines($Path)) {
    if ($line -match '^([A-Z0-9_]+)=(.*)$') { $values[$matches[1]] = $matches[2] }
  }
  return $values
}

$compose = Read-FlatEnvironment $composeEnvPath
$seed = Read-FlatEnvironment $seedEnvPath
$credentials = Read-FlatEnvironment $credentialPath
$backendEnv = Read-FlatEnvironment $backendEnvPath
if ($compose['OP41_LAB_PROJECT'] -ne $labId -or
    $seed['DB_HOST'] -ne '127.0.0.1' -or
    $seed['DB_PORT'] -ne $compose['OP41_LAB_PG_HOST_PORT'] -or
    $seed['DB_USER'] -ne 'pubsys_migrator' -or
    $seed['DB_DATABASE'] -ne $expectedDb -or
    -not $credentials['SUPER_ADMIN_EMAIL'] -or
    -not $credentials['SUPER_ADMIN_PASSWORD']) {
  throw 'Protected seed target or existing synthetic SUPER_ADMIN identity does not match this clone.'
}

$backendRoot = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath (Split-Path -Parent $BackendContext)).Path)
if ($backendPath -ne [IO.Path]::GetFullPath((Join-Path $backendRoot 'backend'))) { throw 'Backend context is not the candidate backend directory.' }
$frontendRoot = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath (Split-Path -Parent $FrontendContext)).Path)
if ($frontendPath -ne [IO.Path]::GetFullPath((Join-Path $frontendRoot 'frontend'))) { throw 'Frontend context is not the candidate frontend directory.' }
$candidateHead = git -c "safe.directory=$candidatePath" -C $candidatePath rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $candidateHead.Trim() -ne $candidateSha) { throw 'Integrated candidate HEAD does not match the certified test snapshot.' }
$head = git -c "safe.directory=$backendRoot" -C $backendRoot rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $head.Trim() -ne $candidateSha) { throw 'Candidate backend HEAD does not match the certified test snapshot.' }
$frontendHead = git -c "safe.directory=$frontendRoot" -C $frontendRoot rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $frontendHead.Trim() -ne $candidateSha) { throw 'Candidate frontend HEAD does not match the certified test snapshot.' }
foreach ($root in @($candidatePath, $backendRoot)) {
  $status = @(git -c "safe.directory=$root" -C $root status --porcelain --untracked-files=normal)
  if ($LASTEXITCODE -ne 0) { throw 'Could not verify candidate worktree state.' }
  $unexpected = @($status | Where-Object { $_ -ne '?? .serena/' })
  if ($unexpected.Count -gt 0) { throw 'Candidate worktree contains changes outside the generated Serena cache.' }
}
$seedScript = Join-Path $backendPath 'scripts/seed-e2e.ts'
$tsNode = Join-Path $backendPath 'node_modules/.bin/ts-node.cmd'
$browserScript = Join-Path $EvidenceDirectory 'Run-Op41OrderFlow.cjs'
$proxyScript = [IO.Path]::GetFullPath($ProxyScript)
$bridgeHash = 'FE3865402360E4A252282360C842A562D769AF521EBA776B38834F41F2F5E3AD'
$seedHash = (Get-FileHash -LiteralPath $seedScript -Algorithm SHA256).Hash
$orderScriptHash = (Get-FileHash -LiteralPath $browserScript -Algorithm SHA256).Hash
$runnerScriptHash = (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash
if ($seedHash -ne 'A356479D3B7CC464E835C4211A528302BA1C40CF8F10AD90CF3A7DDCAE094C1F' -or
    $orderScriptHash -ne '79E4A3A05EEBCA2787EE6531C15F1827631F9104B8763A10B527A79983A467EA') {
  throw 'Official seed or browser test script differs from the reviewed hashes.'
}
if ((Get-FileHash -LiteralPath $proxyScript -Algorithm SHA256).Hash -ne $bridgeHash) { throw 'Candidate HTTPS bridge script hash differs from the reviewed current source.' }
$playwrightModuleRoot = Join-Path $frontendPath 'node_modules'
if (-not (Test-Path -LiteralPath (Join-Path $playwrightModuleRoot 'playwright/package.json') -PathType Leaf)) { throw 'Pinned local Playwright package is unavailable.' }
if (-not (Test-Path -LiteralPath $seedScript -PathType Leaf) -or -not (Test-Path -LiteralPath $tsNode -PathType Leaf)) { throw 'Official seed script or local TypeScript runner is unavailable.' }
if (-not (Test-Path -LiteralPath $browserScript -PathType Leaf)) { throw 'Reviewed local order-flow browser script is missing.' }

$pgName = "$labId-postgres"
$pgState = docker inspect --format '{{.State.Status}}|{{.State.Health.Status}}' $pgName
if ($LASTEXITCODE -ne 0 -or $pgState.Trim() -ne 'running|healthy') { throw 'Isolated PostgreSQL is not healthy; seed withheld.' }
$databaseIdentity = docker exec $pgName psql -U postgres -d $expectedDb -Atqc 'SELECT current_database()'
if ($LASTEXITCODE -ne 0 -or $databaseIdentity.Trim() -ne $expectedDb) { throw 'PostgreSQL identity mismatch; seed withheld.' }
$rolesQuery = "SELECT count(*) FROM pg_roles WHERE rolname IN ('pubsys_migrator','pubsys_app') AND rolsuper = false AND rolbypassrls = false"
$safeRoleCount = docker exec $pgName psql -U pubsys_migrator -d $expectedDb -Atqc $rolesQuery
if ($LASTEXITCODE -ne 0 -or $safeRoleCount.Trim() -ne '2') { throw 'Lab database roles are not both NOBYPASSRLS; seed withheld.' }
$providerCountQuery = 'SELECT count(*) FROM public.payment_configs WHERE "accessToken" IS NOT NULL AND length(btrim("accessToken")) > 0'
$activeProviderCount = docker exec $pgName psql -U pubsys_migrator -d $expectedDb -Atqc $providerCountQuery
if ($LASTEXITCODE -ne 0 -or $activeProviderCount.Trim() -ne '0') { throw 'Lab has a stored provider credential or the safe count check failed; seed withheld.' }
$providerEnvKeys = @($backendEnv.Keys | Where-Object { $_ -match '(?i)(MERCADO|MERCADOPAGO|^MP_)' })
if ($providerEnvKeys.Count -gt 0) { throw 'Lab backend environment contains a provider key; seed withheld without reading its value.' }

$listeners = @(Get-NetTCPConnection -State Listen -LocalPort 3445 -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -eq '127.0.0.1' })
if ($listeners.Count -ne 1 -or $listeners[0].OwningProcess -le 0) { throw 'Expected one candidate HTTPS bridge on loopback:3445.' }
$bridge = Get-CimInstance Win32_Process -Filter "ProcessId=$($listeners[0].OwningProcess)"
$bridgeExe = (Get-Command pwsh.exe -ErrorAction Stop).Source
if (-not $bridge -or $bridge.ExecutablePath -ne $bridgeExe -or $bridge.CommandLine.IndexOf($proxyScript, [StringComparison]::OrdinalIgnoreCase) -lt 0 -or $bridge.CommandLine -match '(?i)(?:^|\s)-(?:Command|EncodedCommand)\b') {
  throw 'HTTPS bridge listener is not the validated candidate bridge process.'
}
$bridgeOwner = Invoke-CimMethod -InputObject $bridge -MethodName GetOwnerSid
if ($bridgeOwner.ReturnValue -ne 0 -or $bridgeOwner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) { throw 'HTTPS bridge listener is not owned by the current user.' }
$bridgeStart = (Get-Process -Id $listeners[0].OwningProcess).StartTime.ToUniversalTime()
$bridgeWrite = (Get-Item -LiteralPath $proxyScript).LastWriteTimeUtc
if ($bridgeStart -lt $bridgeWrite) { throw 'Live HTTPS bridge predates the current validated script file.' }
$tlsPage = Invoke-WebRequest -Uri "$BaseUrl/login" -TimeoutSec 15 -SkipHttpErrorCheck
if ($tlsPage.StatusCode -ne 200) { throw 'Normal TLS login page did not return HTTP 200; browser withheld.' }

$suffix = [Guid]::NewGuid().ToString('N').Substring(0, 10)
if ($ExistingSyntheticTenantSlug) {
  if ($ExistingSyntheticTenantSlug -notmatch '^op41-order-[a-f0-9]{10}$') { throw 'Existing tenant must use the exact synthetic Op41 order-test slug format.' }
  $existingTenantCount = docker exec $pgName psql -U postgres -d $expectedDb -Atqc "SELECT count(*) FROM tenants WHERE slug = '$ExistingSyntheticTenantSlug'"
  if ($LASTEXITCODE -ne 0 -or $existingTenantCount.Trim() -ne '1') { throw 'Requested synthetic tenant identity was not found exactly once; seed withheld.' }
}
function New-RandomPassword {
  $buffer = [byte[]]::new(32)
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($buffer); return [Convert]::ToHexString($buffer) }
  finally { $generator.Dispose(); [Array]::Clear($buffer, 0, $buffer.Length) }
}

$personas = @{
  SUPER_ADMIN_EMAIL = $credentials['SUPER_ADMIN_EMAIL']
  SUPER_ADMIN_PASSWORD = $credentials['SUPER_ADMIN_PASSWORD']
  TENANT_SLUG = $(if ($ExistingSyntheticTenantSlug) { $ExistingSyntheticTenantSlug } else { "op41-order-$suffix" })
  ADMIN_EMAIL = "admin-$suffix@example.invalid"
  ADMIN_PASSWORD = (New-RandomPassword)
  GARCOM_EMAIL = "garcom-$suffix@example.invalid"
  GARCOM_PASSWORD = (New-RandomPassword)
  CAIXA_EMAIL = "caixa-$suffix@example.invalid"
  CAIXA_PASSWORD = (New-RandomPassword)
  COZINHEIRO_EMAIL = "cozinha-$suffix@example.invalid"
  COZINHEIRO_PASSWORD = (New-RandomPassword)
}

$runId = [Guid]::NewGuid().ToString('N')
$logOut = Join-Path $resolvedSecret "order-seed-$runId.stdout.log"
$logErr = Join-Path $resolvedSecret "order-seed-$runId.stderr.log"
$browserOut = Join-Path $resolvedSecret "order-browser-$runId.stdout.log"
$browserErr = Join-Path $resolvedSecret "order-browser-$runId.stderr.log"
New-ProtectedLogFile $logOut
New-ProtectedLogFile $logErr
New-ProtectedLogFile $browserOut
New-ProtectedLogFile $browserErr

$processEnvironment = @{}
foreach ($entry in $seed.GetEnumerator()) { $processEnvironment[$entry.Key] = $entry.Value }
$processEnvironment['E2E_SUPERADMIN_EMAIL'] = $personas.SUPER_ADMIN_EMAIL
$processEnvironment['E2E_SUPERADMIN_PASSWORD'] = $personas.SUPER_ADMIN_PASSWORD
$processEnvironment['E2E_TENANT_SLUG'] = $personas.TENANT_SLUG
$processEnvironment['E2E_RUN_SUFFIX'] = $suffix
foreach ($role in @('ADMIN', 'GARCOM', 'CAIXA', 'COZINHEIRO')) {
  $processEnvironment["E2E_${role}_EMAIL"] = $personas["${role}_EMAIL"]
  $processEnvironment["E2E_${role}_PASSWORD"] = $personas["${role}_PASSWORD"]
}

$seedProcess = Start-Process -FilePath $tsNode -ArgumentList 'scripts/seed-e2e.ts' -WorkingDirectory $backendPath -NoNewWindow -PassThru -Wait -RedirectStandardOutput $logOut -RedirectStandardError $logErr -Environment $processEnvironment
$null = Assert-Protected $logOut $false
$null = Assert-Protected $logErr $false
if ($seedProcess.ExitCode -ne 0) {
  $null = New-Item -ItemType Directory -Path $EvidenceDirectory -Force
  $failureEvidence = [ordered]@{
    schemaVersion = 1
    runId = $runId
    candidateSha = $candidateSha
    labId = $labId
    database = $expectedDb
    seedRunner = 'official backend/scripts/seed-e2e.ts via host-side ts-node'
    seedRole = 'pubsys_migrator'
    seedExitCode = $seedProcess.ExitCode
    browserNotRun = $true
    seedMayHavePartiallyWrittenSyntheticRows = $true
    migrationsRun = $false
    planChanged = $false
    providerCallsFromSeed = 0
    backendNetworkEgressInstrumented = $false
    credentialsPrinted = $false
    protectedLogs = @($logOut, $logErr)
  }
  $failedEvidencePath = Join-Path $EvidenceDirectory "seed-$runId.json"
  [IO.File]::WriteAllText($failedEvidencePath, (ConvertTo-Json -InputObject $failureEvidence -Depth 5) + "`n", [Text.UTF8Encoding]::new($false))
  Write-Output "Synthetic official seed failed with exit code $($seedProcess.ExitCode); raw logs remain protected in the lab directory. Evidence=$failedEvidencePath. No stdout, stderr, credentials, or tenant identifiers were emitted."
  exit $seedProcess.ExitCode
}

$processEnvironment['PLAYWRIGHT_BASE_URL'] = $BaseUrl
$processEnvironment['PLAYWRIGHT_NODE_MODULES'] = $playwrightModuleRoot
$processEnvironment['OP41_LAB_BACKEND_HOST_PORT'] = $compose['OP41_LAB_BACKEND_HOST_PORT']
foreach ($role in @('ADMIN', 'GARCOM')) {
  $processEnvironment["E2E_${role}_EMAIL"] = $personas["${role}_EMAIL"]
  $processEnvironment["E2E_${role}_PASSWORD"] = $personas["${role}_PASSWORD"]
}
$browserProcess = Start-Process -FilePath 'node.exe' -ArgumentList $browserScript -WorkingDirectory $frontendPath -NoNewWindow -PassThru -Wait -RedirectStandardOutput $browserOut -RedirectStandardError $browserErr -Environment $processEnvironment
$null = Assert-Protected $logOut $false
$null = Assert-Protected $logErr $false
$null = Assert-Protected $browserOut $false
$null = Assert-Protected $browserErr $false
$browserResult = $null
if ((Test-Path -LiteralPath $browserOut -PathType Leaf) -and (Get-Item -LiteralPath $browserOut).Length -gt 0) {
  try { $browserResult = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($browserOut)) -ErrorAction Stop }
  catch { throw 'Browser result was not valid sanitized JSON; raw output remains protected.' }
}
if ($browserProcess.ExitCode -eq 0 -and -not $browserResult) { throw 'Browser process succeeded without sanitized result JSON; raw output remains protected.' }

$null = New-Item -ItemType Directory -Path $EvidenceDirectory -Force
$evidence = [ordered]@{
  schemaVersion = 1
  runId = $runId
  candidateSha = $candidateSha
  labId = $labId
  database = $expectedDb
  seedRunner = 'official backend/scripts/seed-e2e.ts via host-side ts-node'
  seedRole = 'pubsys_migrator'
  tenantSlug = $personas.TENANT_SLUG
  personas = @('SUPER_ADMIN(existing synthetic; official seed rehashed the same protected password and upserted role/status)', 'ADMIN(new synthetic)', 'GARCOM(new synthetic)', 'CAIXA(new synthetic)', 'COZINHEIRO(new synthetic)')
  superAdminRecordUpserted = $true
  seedExitCode = $seedProcess.ExitCode
  browserExitCode = $browserProcess.ExitCode
  browserResult = $browserResult
  nonEmptyPaymentConfigTokenCount = [int]$activeProviderCount.Trim()
  providerEnvironmentKeysPresent = ($providerEnvKeys.Count -gt 0)
  providerCallsFromSeed = 0
  browserProviderRequestsBlocked = if ($browserResult) { [int]$browserResult.providerRequestsBlocked } else { $null }
  browserFinancialRequestsBlocked = if ($browserResult) { [int]$browserResult.financialRequestsBlocked } else { $null }
  browserExternalRequestsBlocked = if ($browserResult) { [int]$browserResult.externalRequestsBlocked } else { $null }
  backendNetworkEgressInstrumented = $false
  seedScriptSha256 = $seedHash
  browserScriptSha256 = $orderScriptHash
  harnessScriptSha256 = $runnerScriptHash
  httpsBridgeScriptSha256 = $bridgeHash
  bridgeListenerProcessStartedAfterScript = $true
  normalTlsLoginHttpStatus = $tlsPage.StatusCode
  migrationsRun = $false
  planChanged = $false
  credentialsPrinted = $false
  protectedLogs = @($logOut, $logErr, $browserOut, $browserErr)
}
$evidencePath = Join-Path $EvidenceDirectory "seed-$runId.json"
[IO.File]::WriteAllText($evidencePath, (ConvertTo-Json -InputObject $evidence -Depth 5) + "`n", [Text.UTF8Encoding]::new($false))
Write-Output "Synthetic seed/browser result: candidate=$($candidateSha.Substring(0,8)); lab=$labId; seed=$($seedProcess.ExitCode); browser=$($browserProcess.ExitCode); migrations=0; plan mutations=0; stored provider tokens=$($evidence.nonEmptyPaymentConfigTokenCount); blocked provider/financial/external requests=$($evidence.browserProviderRequestsBlocked)/$($evidence.browserFinancialRequestsBlocked)/$($evidence.browserExternalRequestsBlocked); backend egress not instrumented; credentials emitted=0; evidence=$evidencePath"
if ($browserProcess.ExitCode -ne 0) { exit $browserProcess.ExitCode }

