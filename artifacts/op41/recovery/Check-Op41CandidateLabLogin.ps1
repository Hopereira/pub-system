[CmdletBinding()]
param([Parameter(Mandatory = $true)][string]$SecretDirectory)

$ErrorActionPreference = 'Stop'
$baseUri = 'https://localhost:3444'
$credentialPath = Join-Path $SecretDirectory 'credentials.txt'
$adminCredentialPath = Join-Path $SecretDirectory 'tenant-admin-api.txt'

function Assert-ProtectedCredentialPath([string]$Path, [bool]$Directory) {
  if (-not (Test-Path -LiteralPath $Path)) { throw 'Protected credential path is missing.' }
  $item = Get-Item -LiteralPath $Path -Force
  if (($Directory -and -not $item.PSIsContainer) -or (-not $Directory -and $item.PSIsContainer)) {
    throw 'Protected credential path has an unexpected type.'
  }
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw 'Protected credential path cannot be a reparse point.'
  }
  $acl = Get-Acl -LiteralPath $Path
  $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if (-not $acl.AreAccessRulesProtected -or
      $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $ownerSid) {
    throw 'Protected credential path ACL or owner is unsafe.'
  }
  $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if ($rules.Count -ne 2) { throw 'Protected credential path ACL must contain only current user and SYSTEM.' }
  foreach ($sid in @($ownerSid, 'S-1-5-18')) {
    if (@($rules | Where-Object { $_.IdentityReference.Value -eq $sid }).Count -ne 1) {
      throw 'Protected credential path ACL must contain one rule for current user and SYSTEM.'
    }
  }
  foreach ($rule in $rules) {
    if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or
        $rule.IsInherited -or
        (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) {
      throw 'Protected credential path ACL must grant full control only to current user and SYSTEM.'
    }
  }
}

function Read-ProtectedKeyValueFile([string]$Path) {
  $values = @{}
  foreach ($line in Get-Content -LiteralPath $Path) {
    if ($line -match '^([A-Z0-9_]+)=(.*)$') { $values[$matches[1]] = $matches[2] }
  }
  return $values
}

function Invoke-CandidateRequest {
  param(
    [Parameter(Mandatory = $true)][string]$Uri,
    [Parameter(Mandatory = $true)][ValidateSet('GET', 'POST')][string]$Method,
    [Microsoft.PowerShell.Commands.WebRequestSession]$WebSession,
    [hashtable]$Body,
    [hashtable]$Headers
  )
  $request = @{
    Uri = $Uri
    Method = $Method
    TimeoutSec = 20
    SkipHttpErrorCheck = $true
  }
  if ($WebSession) { $request.WebSession = $WebSession }
  if ($Body) {
    $request.ContentType = 'application/json'
    $request.Body = $Body | ConvertTo-Json -Compress
  }
  if ($Headers) { $request.Headers = $Headers }
  try {
    return Invoke-WebRequest @request
  } catch {
    throw "Candidate request failed (method=$Method; uri=$Uri; error=$($_.Exception.GetType().Name))."
  }
}

Assert-ProtectedCredentialPath $SecretDirectory $true
Assert-ProtectedCredentialPath $credentialPath $false

$credentials = Read-ProtectedKeyValueFile $credentialPath
foreach ($key in @('SUPER_ADMIN_EMAIL', 'SUPER_ADMIN_PASSWORD')) {
  if (-not $credentials[$key]) { throw 'SUPER_ADMIN synthetic credentials are missing.' }
}
$adminCredentials = $null
$adminFixturePathExists = Test-Path -LiteralPath $adminCredentialPath
$adminFixtureAvailable = $adminFixturePathExists
if ($adminFixtureAvailable) {
  Assert-ProtectedCredentialPath $adminCredentialPath $false
  $adminCredentials = Read-ProtectedKeyValueFile $adminCredentialPath
  foreach ($key in @('ADMIN_EMAIL', 'ADMIN_PASSWORD', 'TENANT_SLUG')) {
    if (-not $adminCredentials[$key]) { throw 'ADMIN synthetic credentials are incomplete.' }
  }
} else {
  Write-Output 'ADMIN login/BFF/direct-backend proof unavailable: clone-local credential fixture is missing.'
}

$superSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$superBody = @{
  email = $credentials['SUPER_ADMIN_EMAIL']
  senha = $credentials['SUPER_ADMIN_PASSWORD']
}
$superLogin = Invoke-CandidateRequest -Uri "$baseUri/api/auth/login" -Method POST -WebSession $superSession -Body $superBody
Write-Output "SUPER_ADMIN login status=$($superLogin.StatusCode); response-bytes=$($superLogin.RawContentLength)."
if ($superLogin.StatusCode -eq 201) {
  $superBff = Invoke-CandidateRequest -Uri "$baseUri/api/proxy/auth/sessions" -Method GET -WebSession $superSession
  Write-Output "SUPER_ADMIN BFF sessions status=$($superBff.StatusCode); response-bytes=$($superBff.RawContentLength)."

  $plansResponse = Invoke-CandidateRequest -Uri "$baseUri/api/proxy/plans?includeInactive=false" -Method GET -WebSession $superSession
  $basicMonthly = 'unavailable'
  if ($plansResponse.StatusCode -eq 200) {
    try {
      $plansPayload = ConvertFrom-Json -InputObject $plansResponse.Content -ErrorAction Stop
      if ($plansPayload.PSObject.Properties.Name -contains 'data') { $plansPayload = $plansPayload.data }
      $basicPlans = @($plansPayload | Where-Object { $_.code -eq 'BASIC' })
      if ($basicPlans.Count -eq 1) { $basicMonthly = $basicPlans[0].priceMonthly }
    } catch {
      $basicMonthly = 'unavailable'
    }
  }
  Write-Output "Plans status=$($plansResponse.StatusCode); response-bytes=$($plansResponse.RawContentLength); BASIC monthly=$basicMonthly."

  foreach ($path in @('/super-admin/pagamentos', '/super-admin/planos')) {
    $page = Invoke-CandidateRequest -Uri "$baseUri$path" -Method GET -WebSession $superSession
    $marker = if ($path.EndsWith('/pagamentos')) { 'Pagamentos SaaS' } else { 'Planos e Faturamento' }
    $markerPresent = $page.Content.Contains($marker)
    Write-Output "SUPER_ADMIN page $path status=$($page.StatusCode); response-bytes=$($page.RawContentLength); expected-marker-present=$markerPresent."
  }
}

if ($adminFixtureAvailable) {
  $adminSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
  $adminBody = @{
    email = $adminCredentials['ADMIN_EMAIL']
    senha = $adminCredentials['ADMIN_PASSWORD']
  }
  $tenantHeader = @{ 'x-tenant-slug' = $adminCredentials['TENANT_SLUG'] }
  $adminLogin = Invoke-CandidateRequest -Uri "$baseUri/api/auth/login" -Method POST -WebSession $adminSession -Body $adminBody -Headers $tenantHeader
  Write-Output "ADMIN login status=$($adminLogin.StatusCode); response-bytes=$($adminLogin.RawContentLength)."

  $directAdmin = Invoke-CandidateRequest -Uri 'http://127.0.0.1:33000/auth/login' -Method POST -Body $adminBody -Headers $tenantHeader
  Write-Output "ADMIN direct backend login status=$($directAdmin.StatusCode); response-bytes=$($directAdmin.RawContentLength)."

  if ($adminLogin.StatusCode -eq 201) {
    $adminBff = Invoke-CandidateRequest -Uri "$baseUri/api/proxy/auth/sessions" -Method GET -WebSession $adminSession
    Write-Output "ADMIN BFF sessions status=$($adminBff.StatusCode); response-bytes=$($adminBff.RawContentLength)."
  }
}
