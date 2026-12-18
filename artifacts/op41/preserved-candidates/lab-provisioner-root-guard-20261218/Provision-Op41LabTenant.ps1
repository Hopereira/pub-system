[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$SecretDirectory)

$ErrorActionPreference = 'Stop'
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$systemSid = 'S-1-5-18'
$proxyScript = Join-Path $scriptRoot 'Local-Op41HttpsProxy.ps1'
$proxyHash = '3B229A993F3B245BF4F7905CB33E136227E8B84186162059FAA83D0B518EAEA5'
$proxyAddress = '127.0.0.1'
$proxyPort = 3443
$frontendPort = 3012
$backendPort = 3000
$proxyUri = 'https://localhost:3443'
$credentialPath = Join-Path $SecretDirectory 'credentials.txt'
$frontendEnvPath = Join-Path $SecretDirectory 'frontend.env'
$backendTlsCertPath = Join-Path $SecretDirectory 'backend-tls.crt'
$backendTlsKeyPath = Join-Path $SecretDirectory 'backend-tls.key'
$outputPath = Join-Path $SecretDirectory 'tenant-admin-api.txt'
$markerPath = Join-Path $SecretDirectory 'tenant-provision.operation.json'

function Assert-ProtectedPath([string]$Path, [bool]$Directory) {
  if (-not (Test-Path -LiteralPath $Path)) { throw 'Protected lab path is missing.' }
  $item = Get-Item -LiteralPath $Path -Force
  if (($Directory -and -not $item.PSIsContainer) -or (-not $Directory -and $item.PSIsContainer)) {
    throw 'Protected lab path has an unexpected type.'
  }
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw 'Protected lab path cannot be a reparse point.'
  }

  $acl = Get-Acl -LiteralPath $Path
  if (-not $acl.AreAccessRulesProtected) { throw 'Lab ACL inherits access rules; refusing provisioning.' }
  $pathOwner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
  if ($pathOwner -ne $ownerSid) { throw 'Lab path owner differs from the current user.' }
  $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
  if ($rules.Count -ne 2) { throw 'Lab path ACL must contain only current user and SYSTEM.' }
  foreach ($rule in $rules) {
    $isAllowedRule = $rule.AccessControlType -eq [Security.AccessControl.AccessControlType]::Allow -and -not $rule.IsInherited -and $rule.IdentityReference.Value -in @($ownerSid, $systemSid) -and (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -eq [Security.AccessControl.FileSystemRights]::FullControl)
    if (-not $isAllowedRule) {
      throw 'Lab path ACL must grant full control only to current user and SYSTEM.'
    }
  }
  return $acl
}

function Assert-LabIdentity([string]$Path) {
  $fullPath = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $Path).Path)
  $allowedRoots = @(
    [IO.Path]::GetFullPath((Join-Path $env:TEMP 'pubsystem-op41-lab-v2')),
    [IO.Path]::GetFullPath((Join-Path $env:TEMP 'pubsystem-op41-lab-v2-reference-20261210'))
  )
  $allowedProjectPath = $false
  foreach ($root in $allowedRoots) {
    $relative = [IO.Path]::GetRelativePath($root, $fullPath)
    if ($relative -cmatch '^op41-lab-v2-[a-f0-9]{10}$') {
      $allowedProjectPath = $true
      break
    }
  }
  if (-not $allowedProjectPath) {
    throw 'Refusing provisioning outside the unique Op41 lab secret directory.'
  }
}

function Assert-ReviewedProxy {
  if (-not (Test-Path -LiteralPath $proxyScript -PathType Leaf)) { throw 'Reviewed local TLS proxy script is missing.' }
  if ((Get-FileHash -LiteralPath $proxyScript -Algorithm SHA256).Hash -ne $proxyHash) {
    throw 'Local TLS proxy script differs from the reviewed version.'
  }
  $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $proxyPort -ErrorAction SilentlyContinue)
  if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne $proxyAddress -or $listeners[0].OwningProcess -le 0) {
    throw "Expected exactly one reviewed local TLS proxy listener on 127.0.0.1:$proxyPort."
  }
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($listeners[0].OwningProcess)"
  $expectedExecutable = 'C:\Program Files\PowerShell\7\pwsh.exe'
  $expectedProxyArguments = @("-File $proxyScript", "-ListenPort $proxyPort", "-FrontendPort $frontendPort", "-BackendProxyPort $backendPort")
  if (-not $process -or $process.ExecutablePath -ne $expectedExecutable -or $process.CommandLine -match '(?i)(?:^|\s)-(?:Command|EncodedCommand)\b') {
    throw 'TLS listener process is not the pinned PowerShell proxy.'
  }
  foreach ($argument in $expectedProxyArguments) {
    if ($process.CommandLine.IndexOf($argument, [StringComparison]::OrdinalIgnoreCase) -lt 0) { throw 'TLS listener process arguments differ from the protected lab port configuration.' }
  }
  $processOwner = Invoke-CimMethod -InputObject $process -MethodName GetOwnerSid
  if ($processOwner.ReturnValue -ne 0 -or $processOwner.Sid -ne $ownerSid) {
    throw 'TLS proxy listener is not owned by the current user.'
  }
  $page = Invoke-WebRequest -Uri "$proxyUri/login" -TimeoutSec 15 -SkipHttpErrorCheck
  if ($page.StatusCode -ne 200) { throw 'Normal-TLS login page did not return HTTP 200.' }
}

function Read-FlatCredentialFile([string]$Path) {
  $values = @{}
  foreach ($line in Get-Content -LiteralPath $Path) {
    if ($line -match '^([A-Z0-9_]+)=(.*)$') { $values[$matches[1]] = $matches[2] }
  }
  return $values
}

function Write-AtomicProtectedFile([string]$Path, [string]$Contents, $DirectoryAcl) {
  $temporary = Join-Path $SecretDirectory ('.op41-' + [Guid]::NewGuid().ToString('N') + '.tmp')
  try {
    [IO.File]::WriteAllText($temporary, $Contents, [Text.UTF8Encoding]::new($false))
    Set-Acl -LiteralPath $temporary -AclObject $DirectoryAcl
    if (Test-Path -LiteralPath $Path -PathType Leaf) {
      [IO.File]::Move($temporary, $Path, $true)
    } else {
      [IO.File]::Move($temporary, $Path)
    }
  } finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
  }
}

function Read-Marker([string]$Path) {
  $raw = Get-Content -LiteralPath $Path -Raw
  $marker = ConvertFrom-Json -InputObject $raw -AsHashtable -ErrorAction Stop
  if ($marker.schemaVersion -ne 1 -or $marker.operationId -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or $marker.slug -notmatch '^op41-admin-[a-f0-9]{10}$' -or $marker.adminEmail -notmatch '^admin-[a-f0-9]{10}@example\.invalid$' -or $marker.adminPassword -notmatch '^[A-F0-9]{64}$' -or $marker.state -notin @('PREPARED', 'COMPLETED')) {
    throw 'Provisioning marker is invalid; automatic retry is withheld.'
  }
  return $marker
}

function Save-Marker($Marker, $DirectoryAcl) {
  $json = ConvertTo-Json -InputObject $Marker -Depth 4 -Compress
  Write-AtomicProtectedFile $markerPath ($json + "`n") $DirectoryAcl
}

function Get-TenantBySlug($Session, [string]$Slug) {
  $response = Invoke-WebRequest -Uri "$proxyUri/api/proxy/super-admin/tenants" -WebSession $Session -TimeoutSec 30 -SkipHttpErrorCheck
  if ($response.StatusCode -ne 200) { throw 'Tenant recovery lookup failed; no provisioning POST was sent.' }
  try { $payload = ConvertFrom-Json -InputObject $response.Content -AsHashtable -ErrorAction Stop }
  catch { throw 'Tenant recovery lookup returned an invalid response; no provisioning POST was sent.' }
  if ($payload -is [System.Collections.IDictionary] -and $payload.ContainsKey('data')) { $payload = $payload.data }
  return @($payload | Where-Object { $_.slug -ceq $Slug })
}

function Confirm-AdminLogin($Marker) {
  $session = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
  $body = @{ email = $Marker.adminEmail; senha = $Marker.adminPassword } | ConvertTo-Json -Compress
  $login = Invoke-WebRequest -Uri "$proxyUri/api/auth/login" -Method Post -ContentType 'application/json' `
    -Headers @{ 'x-tenant-slug' = $Marker.slug } -Body $body -WebSession $session -TimeoutSec 20 -SkipHttpErrorCheck
  if ($login.StatusCode -ne 201) { return $false }
  $bff = Invoke-WebRequest -Uri "$proxyUri/api/proxy/auth/sessions" -WebSession $session -TimeoutSec 20 -SkipHttpErrorCheck
  return $bff.StatusCode -eq 200
}

function Complete-Provisioning($Marker, $DirectoryAcl) {
  $writeCredentials = $true
  if (Test-Path -LiteralPath $outputPath -PathType Leaf) {
    Assert-ProtectedPath $outputPath $false | Out-Null
    $existingCredentials = Read-FlatCredentialFile $outputPath
    $writeCredentials = $existingCredentials['ADMIN_EMAIL'] -cne $Marker.adminEmail -or $existingCredentials['ADMIN_PASSWORD'] -cne $Marker.adminPassword -or $existingCredentials['TENANT_SLUG'] -cne $Marker.slug
  }
  if ($writeCredentials) {
    $record = "ADMIN_EMAIL=$($Marker.adminEmail)`nADMIN_PASSWORD=$($Marker.adminPassword)`nTENANT_SLUG=$($Marker.slug)`n"
    Write-AtomicProtectedFile $outputPath $record $DirectoryAcl
  }
  $Marker.state = 'COMPLETED'
  Save-Marker $Marker $DirectoryAcl
  Write-Output 'Official SUPER_ADMIN provisioning API confirmed one synthetic tenant and ADMIN; credentials remain in the protected lab directory.'
}

$directoryAcl = Assert-ProtectedPath $SecretDirectory $true
Assert-LabIdentity $SecretDirectory
$composeEnvPath = Join-Path $SecretDirectory 'compose.env'
Assert-ProtectedPath $composeEnvPath $false | Out-Null
Assert-ProtectedPath $frontendEnvPath $false | Out-Null
Assert-ProtectedPath $backendTlsCertPath $false | Out-Null
Assert-ProtectedPath $backendTlsKeyPath $false | Out-Null
$composeSettings = Read-FlatCredentialFile $composeEnvPath
if ($composeSettings['OP41_LAB_PROXY_HOST_PORT']) { $proxyPort = [int]$composeSettings['OP41_LAB_PROXY_HOST_PORT'] }
if ($composeSettings['OP41_LAB_FRONTEND_HOST_PORT']) { $frontendPort = [int]$composeSettings['OP41_LAB_FRONTEND_HOST_PORT'] }
if ($composeSettings['OP41_LAB_BACKEND_HOST_PORT']) { $backendPort = [int]$composeSettings['OP41_LAB_BACKEND_HOST_PORT'] }
$proxyUri = if ($composeSettings['OP41_LAB_FRONTEND_ORIGIN']) { $composeSettings['OP41_LAB_FRONTEND_ORIGIN'] } else { "https://localhost:$proxyPort" }
$proxyPorts = @($proxyPort, $frontendPort, $backendPort)
if (@($proxyPorts | Where-Object { $_ -lt 1024 -or $_ -gt 65535 }).Count -gt 0 -or @($proxyPorts | Select-Object -Unique).Count -ne 3) { throw 'Protected loopback port configuration is invalid.' }
if ($proxyUri -ne "https://localhost:$proxyPort") { throw 'Protected HTTPS origin does not match the configured proxy port.' }
Assert-ProtectedPath $credentialPath $false | Out-Null
Assert-ReviewedProxy
$credentials = Read-FlatCredentialFile $credentialPath
if (-not $credentials['SUPER_ADMIN_EMAIL'] -or -not $credentials['SUPER_ADMIN_PASSWORD']) {
  throw 'Protected SUPER_ADMIN credentials are incomplete.'
}

$superSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$superBody = @{ email = $credentials['SUPER_ADMIN_EMAIL']; senha = $credentials['SUPER_ADMIN_PASSWORD'] } | ConvertTo-Json -Compress
$superLogin = Invoke-WebRequest -Uri "$proxyUri/api/auth/login" -Method Post -ContentType 'application/json' -Body $superBody `
  -WebSession $superSession -TimeoutSec 20 -SkipHttpErrorCheck
if ($superLogin.StatusCode -ne 201) { throw 'SUPER_ADMIN login failed; synthetic tenant provisioning withheld.' }

$marker = $null
if (Test-Path -LiteralPath $markerPath -PathType Leaf) {
  Assert-ProtectedPath $markerPath $false | Out-Null
  $marker = Read-Marker $markerPath
} elseif (Test-Path -LiteralPath $outputPath -PathType Leaf) {
  # Adopt credentials produced by the earlier non-marker provisioner only after
  # checking the matching tenant and authenticating that exact admin identity.
  Assert-ProtectedPath $outputPath $false | Out-Null
  $legacy = Read-FlatCredentialFile $outputPath
  $marker = @{
    schemaVersion = 1
    operationId = [Guid]::NewGuid().ToString()
    slug = $legacy['TENANT_SLUG']
    adminEmail = $legacy['ADMIN_EMAIL']
    adminPassword = $legacy['ADMIN_PASSWORD']
    state = 'PREPARED'
  }
  if ($marker.slug -notmatch '^op41-admin-[a-f0-9]{10}$' -or $marker.adminEmail -notmatch '^admin-[a-f0-9]{10}@example\.invalid$' -or $marker.adminPassword -notmatch '^[A-F0-9]{64}$') {
    throw 'Existing synthetic ADMIN credentials do not match this provisioner format.'
  }
  Save-Marker $marker $directoryAcl
} else {
  $randomBytes = [byte[]]::new(32)
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($randomBytes); $adminPassword = [Convert]::ToHexString($randomBytes) }
  finally { $rng.Dispose(); [Array]::Clear($randomBytes, 0, $randomBytes.Length) }
  $suffix = [Guid]::NewGuid().ToString('N').Substring(0, 10)
  $marker = @{
    schemaVersion = 1
    operationId = [Guid]::NewGuid().ToString()
    slug = "op41-admin-$suffix"
    adminEmail = "admin-$suffix@example.invalid"
    adminPassword = $adminPassword
    state = 'PREPARED'
  }
  Save-Marker $marker $directoryAcl
  $adminPassword = $null
}

$existingTenant = @(Get-TenantBySlug $superSession $marker.slug)
if ($existingTenant.Count -gt 1) { throw 'Multiple tenants match the provisioning operation; reconciliation required.' }
if ($existingTenant.Count -eq 1) {
  if (-not (Confirm-AdminLogin $marker)) {
    throw 'Tenant slug already exists but its ADMIN credentials did not authenticate; no duplicate was created.'
  }
  if ($marker.state -eq 'COMPLETED' -and (Test-Path -LiteralPath $outputPath -PathType Leaf)) {
    $existingCredentials = Read-FlatCredentialFile $outputPath
    if ($existingCredentials['ADMIN_EMAIL'] -ceq $marker.adminEmail -and $existingCredentials['ADMIN_PASSWORD'] -ceq $marker.adminPassword -and $existingCredentials['TENANT_SLUG'] -ceq $marker.slug) {
      Write-Output 'Provisioning operation already completed; verified existing tenant and ADMIN without another POST.'
      return
    }
  }
  Complete-Provisioning $marker $directoryAcl
  return
}
if ($marker.state -eq 'COMPLETED') {
  throw 'Completed provisioning marker has no matching tenant; automatic recreation is withheld.'
}

$body = @{
  nome = "Tenant Op41 $($marker.slug.Substring('op41-admin-'.Length))"
  slug = $marker.slug
  plano = 'BASIC'
  nomeFantasia = "PubSystem Op41 $($marker.slug.Substring('op41-admin-'.Length))"
  razaoSocial = "PubSystem Op41 Sintetico $($marker.slug.Substring('op41-admin-'.Length))"
  adminNome = 'Administrador Sintetico Op41'
  adminEmail = $marker.adminEmail
  adminSenha = $marker.adminPassword
} | ConvertTo-Json -Compress
$postStatus = 0
try {
  $provision = Invoke-WebRequest -Uri "$proxyUri/api/proxy/super-admin/tenants" -Method Post -ContentType 'application/json' `
    -Body $body -WebSession $superSession -TimeoutSec 30 -SkipHttpErrorCheck
  $postStatus = [int]$provision.StatusCode
} catch {
  # The API may have committed before the connection failed. Preserve the
  # marker and reconcile by slug on the next run; never generate a new slug.
  $postStatus = 0
} finally {
  $body = $null
}

if ($postStatus -ne 201 -and $postStatus -ne 409) {
  throw 'Provisioning response was uncertain or unsuccessful; marker retained for safe slug-based recovery.'
}
$existingTenant = @(Get-TenantBySlug $superSession $marker.slug)
if ($existingTenant.Count -ne 1) {
  throw 'Provisioning response could not be reconciled by slug; marker retained and no retry was sent.'
}
if (-not (Confirm-AdminLogin $marker)) {
  throw 'Tenant exists but ADMIN login verification failed; marker retained for manual reconciliation.'
}
Complete-Provisioning $marker $directoryAcl
