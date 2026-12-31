[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$SecretDirectory)

$ErrorActionPreference = 'Stop'
$credentialPath = Join-Path $SecretDirectory 'credentials.txt'
function Assert-ProtectedCredentialPath([string]$Path, [bool]$Directory) {
  if (-not (Test-Path -LiteralPath $Path)) { throw 'Protected credential path is missing.' }
  $item = Get-Item -LiteralPath $Path -Force
  if (($Directory -and -not $item.PSIsContainer) -or (-not $Directory -and $item.PSIsContainer)) { throw 'Protected credential path has an unexpected type.' }
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Protected credential path cannot be a reparse point.' }
  $acl = Get-Acl -LiteralPath $Path
  $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $ownerSid) { throw 'Protected credential path ACL or owner is unsafe.' }
  $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
  if ($rules.Count -ne 2) { throw 'Protected credential path ACL must contain only current user and SYSTEM.' }
  foreach ($sid in @($ownerSid, 'S-1-5-18')) {
    if (@($rules | Where-Object { $_.IdentityReference.Value -eq $sid }).Count -ne 1) { throw 'Protected credential path ACL must contain one rule for current user and SYSTEM.' }
  }
  foreach ($rule in $rules) {
    if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or $rule.IsInherited -or (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) { throw 'Protected credential path ACL must grant full control only to current user and SYSTEM.' }
  }
}
Assert-ProtectedCredentialPath $SecretDirectory $true
Assert-ProtectedCredentialPath $credentialPath $false
$credentials = @{}
foreach ($line in Get-Content -LiteralPath $credentialPath) {
  if ($line -match '^([A-Z_]+)=(.*)$') { $credentials[$matches[1]] = $matches[2] }
}
function Assert-SyntheticLogin([string]$Email, [string]$Password) {
  if ([string]::IsNullOrWhiteSpace($Email) -or [string]::IsNullOrWhiteSpace($Password)) { throw 'Required protected synthetic login input is missing.' }
  if ($Email -notmatch '^[^@\s]+@[^@\s]+\.(?:local|test|invalid)$') { throw 'Refusing login unless the protected identity uses a reserved synthetic email domain.' }
}
Assert-SyntheticLogin $credentials['SUPER_ADMIN_EMAIL'] $credentials['SUPER_ADMIN_PASSWORD']
$adminCredentialPath = Join-Path $SecretDirectory 'tenant-admin-api.txt'
Assert-ProtectedCredentialPath $adminCredentialPath $false
$adminCredentials = @{}
foreach ($line in Get-Content -LiteralPath $adminCredentialPath) {
  if ($line -match '^([A-Z_]+)=(.*)$') { $adminCredentials[$matches[1]] = $matches[2] }
}
Assert-SyntheticLogin $adminCredentials['ADMIN_EMAIL'] $adminCredentials['ADMIN_PASSWORD']
if ($adminCredentials['TENANT_SLUG'] -notmatch '^op41-admin-[a-f0-9]{10}$') { throw 'Refusing login unless the protected tenant selector is synthetic.' }
$session = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$body = @{ email = $credentials['SUPER_ADMIN_EMAIL']; senha = $credentials['SUPER_ADMIN_PASSWORD'] } | ConvertTo-Json -Compress
$response = Invoke-WebRequest -Uri 'https://localhost:3443/api/auth/login' -Method Post -ContentType 'application/json' -Body $body -WebSession $session -TimeoutSec 20 -MaximumRedirection 0 -SkipHttpErrorCheck
Write-Output "SUPER_ADMIN login status=$($response.StatusCode); content-type=$($response.Headers['Content-Type']); response-bytes=$($response.RawContentLength)."
if ($response.StatusCode -eq 201) {
  $bff = Invoke-WebRequest -Uri 'https://localhost:3443/api/proxy/auth/sessions' -WebSession $session -TimeoutSec 20 -MaximumRedirection 0 -SkipHttpErrorCheck
  Write-Output "Authenticated BFF sessions status=$($bff.StatusCode)."
  $plansResponse = Invoke-WebRequest -Uri 'https://localhost:3443/api/proxy/plans?includeInactive=false' -WebSession $session -TimeoutSec 20 -MaximumRedirection 0 -SkipHttpErrorCheck
  $plansPayload = ConvertFrom-Json -InputObject $plansResponse.Content
  if ($plansPayload.PSObject.Properties.Name -contains 'data') { $plansPayload = $plansPayload.data }
  $basicPlans = @($plansPayload | Where-Object { $_.code -eq 'BASIC' })
  $basicMonthly = if ($basicPlans.Count -eq 1) { $basicPlans[0].priceMonthly } else { 'ambiguous' }
  Write-Output "Plans source-of-truth endpoint status=$($plansResponse.StatusCode); BASIC rows=$($basicPlans.Count); BASIC monthly=$basicMonthly."
  foreach ($path in @('/super-admin/pagamentos','/super-admin/planos')) {
    $page = Invoke-WebRequest -Uri "https://localhost:3443$path" -WebSession $session -TimeoutSec 20 -MaximumRedirection 0 -SkipHttpErrorCheck
    $marker = if ($path.EndsWith('/pagamentos')) { 'Pagamentos SaaS' } else { 'Planos e Faturamento' }
    Write-Output "SUPER_ADMIN page $path status=$($page.StatusCode); bytes=$($page.RawContentLength); expected content present=$($page.Content.Contains($marker))."
  }
}
$adminSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$adminBody = @{ email = $adminCredentials['ADMIN_EMAIL']; senha = $adminCredentials['ADMIN_PASSWORD'] } | ConvertTo-Json -Compress
$adminResponse = Invoke-WebRequest -Uri 'https://localhost:3443/api/auth/login' -Method Post -ContentType 'application/json' -Headers @{ 'x-tenant-slug' = $adminCredentials['TENANT_SLUG'] } -Body $adminBody -WebSession $adminSession -TimeoutSec 20 -MaximumRedirection 0 -SkipHttpErrorCheck
Write-Output "ADMIN login status=$($adminResponse.StatusCode)."
 $directAdmin = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/auth/login' -Method Post -ContentType 'application/json' -Headers @{ 'x-tenant-slug' = $adminCredentials['TENANT_SLUG'] } -Body $adminBody -TimeoutSec 20 -MaximumRedirection 0 -SkipHttpErrorCheck
Write-Output "ADMIN direct backend login status=$($directAdmin.StatusCode)."
if ($adminResponse.StatusCode -eq 201) {
  $adminBff = Invoke-WebRequest -Uri 'https://localhost:3443/api/proxy/auth/sessions' -WebSession $adminSession -TimeoutSec 20 -MaximumRedirection 0 -SkipHttpErrorCheck
  Write-Output "ADMIN authenticated BFF sessions status=$($adminBff.StatusCode)."
}
