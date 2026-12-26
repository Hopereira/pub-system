[CmdletBinding()]
param([Parameter(Mandatory = $true)][string]$SecretDirectory)

$ErrorActionPreference = 'Stop'
$baseUri = 'https://localhost:3444'
$containerName = 'op41-lab-v2-3cd5c45871-backend'
$superCredentialPath = Join-Path $SecretDirectory 'credentials.txt'
$expectedSecretDirectory = Join-Path $env:TEMP 'pubsystem-op41-lab-v2\op41-lab-v2-3cd5c45871'
$resolvedSecretDirectory = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $SecretDirectory).Path)
if ($resolvedSecretDirectory -ne [IO.Path]::GetFullPath($expectedSecretDirectory)) {
  throw 'Refusing synthetic provisioning outside the authorized isolated clone.'
}

function Assert-ProtectedPath([string]$Path, [bool]$Directory) {
  if (-not (Test-Path -LiteralPath $Path)) { throw 'Protected path is missing.' }
  $item = Get-Item -LiteralPath $Path -Force
  if (($Directory -and -not $item.PSIsContainer) -or (-not $Directory -and $item.PSIsContainer)) { throw 'Protected path type is invalid.' }
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Protected path cannot be a reparse point.' }
  $acl = Get-Acl -LiteralPath $Path
  $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $ownerSid) { throw 'Protected path ACL or owner is unsafe.' }
  $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if ($rules.Count -ne 2) { throw 'Protected path ACL must contain only current user and SYSTEM.' }
  foreach ($sid in @($ownerSid, 'S-1-5-18')) {
    if (@($rules | Where-Object { $_.IdentityReference.Value -eq $sid }).Count -ne 1) { throw 'Protected path ACL principals are invalid.' }
  }
  foreach ($rule in $rules) {
    if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or $rule.IsInherited -or
        (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) {
      throw 'Protected path permissions are invalid.'
    }
  }
}

function Read-ProtectedCredentials([string]$Path) {
  $map = @{}
  foreach ($line in Get-Content -LiteralPath $Path) {
    if ($line -match '^([A-Z0-9_]+)=(.*)$') { $map[$matches[1]] = $matches[2] }
  }
  return $map
}

function Invoke-LocalRequest {
  param(
    [Parameter(Mandatory = $true)][string]$Uri,
    [Parameter(Mandatory = $true)][ValidateSet('GET','POST')][string]$Method,
    [Microsoft.PowerShell.Commands.WebRequestSession]$Session,
    [hashtable]$Body,
    [hashtable]$Headers
  )
  $request = @{ Uri = $Uri; Method = $Method; TimeoutSec = 25; SkipHttpErrorCheck = $true }
  if ($Session) { $request.WebSession = $Session }
  if ($Body) { $request.ContentType = 'application/json'; $request.Body = $Body | ConvertTo-Json -Compress }
  if ($Headers) { $request.Headers = $Headers }
  try { return Invoke-WebRequest @request }
  catch { throw "Local synthetic request failed (method=$Method; endpoint=$($Uri.Substring($baseUri.Length)); class=$($_.Exception.GetType().Name))." }
}

Assert-ProtectedPath $SecretDirectory $true
Assert-ProtectedPath $superCredentialPath $false
$mailFlag = (docker exec $containerName sh -lc 'printf "EMAIL_ENABLED=%s" "$EMAIL_ENABLED"' 2>$null | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $mailFlag -cne 'EMAIL_ENABLED=false') { throw 'External email must be disabled in the isolated candidate.' }

$credentials = Read-ProtectedCredentials $superCredentialPath
if (-not $credentials['SUPER_ADMIN_EMAIL'] -or -not $credentials['SUPER_ADMIN_PASSWORD']) { throw 'Synthetic SUPER_ADMIN fixture is missing.' }

$randomBytes = [Security.Cryptography.RandomNumberGenerator]::GetBytes(36)
$adminPassword = [Convert]::ToBase64String($randomBytes).TrimEnd('=').Replace('+','A').Replace('/','B') + '7!a'
[Array]::Clear($randomBytes, 0, $randomBytes.Length)
$suffix = [Guid]::NewGuid().ToString('N').Substring(0,10)
$syntheticSlug = "op41-auth-$suffix"
$syntheticEmail = "admin-$suffix@op41.example.invalid"
$randomBytesB = [Security.Cryptography.RandomNumberGenerator]::GetBytes(36)
$adminPasswordB = [Convert]::ToBase64String($randomBytesB).TrimEnd('=').Replace('+','A').Replace('/','B') + '8!b'
[Array]::Clear($randomBytesB, 0, $randomBytesB.Length)
$suffixB = [Guid]::NewGuid().ToString('N').Substring(0,10)
$syntheticSlugB = "op41-auth-b-$suffixB"
$syntheticEmailB = "admin-b-$suffixB@op41.example.invalid"

function Get-ProvisionedTenantId([object]$Response) {
  try {
    $payload = ConvertFrom-Json -InputObject $Response.Content -ErrorAction Stop
    $tenantId = [string]$payload.tenant.id
    if ($tenantId -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') { throw 'TENANT_ID_INVALID' }
    return $tenantId
  } catch {
    throw 'Clone-local tenant provision response omitted the expected tenant identity.'
  }
}

try {
  $superSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
  $superLogin = Invoke-LocalRequest -Uri "$baseUri/api/auth/login" -Method POST -Session $superSession -Body @{
    email = $credentials['SUPER_ADMIN_EMAIL']; senha = $credentials['SUPER_ADMIN_PASSWORD']
  }
  if ($superLogin.StatusCode -ne 201) { throw "SUPER_ADMIN login failed with HTTP $($superLogin.StatusCode)." }

  $provision = Invoke-LocalRequest -Uri "$baseUri/api/proxy/super-admin/tenants" -Method POST -Session $superSession -Body @{
    nome = "OP41 synthetic auth $suffix"
    slug = $syntheticSlug
    plano = 'FREE'
    nomeFantasia = "OP41 synthetic auth $suffix"
    razaoSocial = "OP41 synthetic auth $suffix"
    email = $syntheticEmail
    adminNome = 'Synthetic ADMIN Verification'
    adminEmail = $syntheticEmail
    adminSenha = $adminPassword
  }
  if ($provision.StatusCode -ne 201) { throw "Synthetic tenant provisioning failed with HTTP $($provision.StatusCode)." }
  $tenantIdA = Get-ProvisionedTenantId $provision

  $provisionB = Invoke-LocalRequest -Uri "$baseUri/api/proxy/super-admin/tenants" -Method POST -Session $superSession -Body @{
    nome = "OP41 synthetic auth B $suffixB"
    slug = $syntheticSlugB
    plano = 'BASIC'
    nomeFantasia = "OP41 synthetic auth B $suffixB"
    razaoSocial = "OP41 synthetic auth B $suffixB"
    email = $syntheticEmailB
    adminNome = 'Synthetic ADMIN Verification B'
    adminEmail = $syntheticEmailB
    adminSenha = $adminPasswordB
  }
  if ($provisionB.StatusCode -ne 201) { throw "Second synthetic tenant provisioning failed with HTTP $($provisionB.StatusCode)." }
  $tenantIdB = Get-ProvisionedTenantId $provisionB

  $adminSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
  $adminLogin = Invoke-LocalRequest -Uri "$baseUri/api/auth/login" -Method POST -Session $adminSession -Body @{
    email = $syntheticEmail; senha = $adminPassword
  } -Headers @{ 'x-tenant-slug' = $syntheticSlug }
  if ($adminLogin.StatusCode -ne 201) { throw "Synthetic ADMIN login failed with HTTP $($adminLogin.StatusCode)." }

  $adminBff = Invoke-LocalRequest -Uri "$baseUri/api/proxy/auth/sessions" -Method GET -Session $adminSession
  if ($adminBff.StatusCode -ne 200) { throw "Synthetic ADMIN BFF failed with HTTP $($adminBff.StatusCode)." }
  $browserScript = Join-Path $PSScriptRoot 'Verify-Op41CandidateAuthenticatedBrowser.cjs'
  if (-not (Test-Path -LiteralPath $browserScript -PathType Leaf)) { throw 'Sanitized candidate browser verifier is missing.' }
  $browserInput = @{
    baseUrl = $baseUri
    superAdminEmail = $credentials['SUPER_ADMIN_EMAIL']
    superAdminPassword = $credentials['SUPER_ADMIN_PASSWORD']
    admins = @(
      @{ email = $syntheticEmail; password = $adminPassword; slug = $syntheticSlug; tenantId = $tenantIdA; expectedPlan = 'FREE' },
      @{ email = $syntheticEmailB; password = $adminPasswordB; slug = $syntheticSlugB; tenantId = $tenantIdB; expectedPlan = 'BASIC' }
    )
  } | ConvertTo-Json -Depth 6 -Compress
  $browserOutput = $browserInput | & node $browserScript
  if ($LASTEXITCODE -ne 0) { throw 'Sanitized authenticated browser proof failed.' }
  Write-Output "SYNTHETIC_ADMIN_PROVISION=PASS;tenants=2;external_email=disabled"
  Write-Output "SUPER_ADMIN_LOGIN=201;TENANT_A_PLAN=FREE;TENANT_B_PLAN=BASIC"
  Write-Output "AUTHENTICATED_BROWSER=$browserOutput"
} finally {
  $superLogin = $null
  $provision = $null
  $provisionB = $null
  $superSession = $null
  $tenantIdA = $null
  $tenantIdB = $null
  $adminLogin = $null
  $adminBff = $null
  $adminSession = $null
  $credentials.Clear()
  $browserInput = $null
  $browserOutput = $null
  $adminPassword = $null
  $adminPasswordB = $null
  $syntheticEmail = $null
  $syntheticEmailB = $null
  $suffix = $null
  $suffixB = $null
  $syntheticSlug = $null
  $syntheticSlugB = $null
  $randomBytes = $null
  $randomBytesB = $null
}
