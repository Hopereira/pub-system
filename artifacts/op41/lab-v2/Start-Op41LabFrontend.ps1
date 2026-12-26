[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$SecretDirectory)

$ErrorActionPreference = 'Stop'
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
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
$composeEnv = Join-Path $SecretDirectory 'compose.env'
$settings = @{}
foreach ($line in Get-Content -LiteralPath $composeEnv) {
  if ($line -match '^([A-Z0-9_]+)=(.*)$') { $settings[$matches[1]] = $matches[2] }
}
$defaultFrontendContext = 'C:/tmp/pubsystem-gate7-retomada-07/.worktrees/op41-restore-rls-candidate/frontend'
$candidateRevision = $settings['OP41_BACKEND_REVISION']
if (-not $candidateRevision) {
  if ($settings['OP41_FRONTEND_CONTEXT'] -ne $defaultFrontendContext) { throw 'Legacy config is accepted only for the fixed 6d5bdf8e frontend context.' }
  $candidateRevision = '6d5bdf8ef825c4259339f47f88892bb2a5de9141'
}
if ($candidateRevision -notmatch '^[a-f0-9]{40}$') { throw 'Protected candidate revision is invalid; frontend build refused.' }
$frontendContext = $settings['OP41_FRONTEND_CONTEXT']
if (-not $frontendContext -or -not (Test-Path -LiteralPath $frontendContext -PathType Container)) { throw 'Pinned frontend source context is missing; frontend build refused.' }
$frontendRevision = git -C $frontendContext rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $frontendRevision.Trim() -ne $candidateRevision) { throw 'Frontend source HEAD differs from protected candidate revision; frontend build refused.' }
$frontendContextRoot = git -C $frontendContext rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($frontendContext).TrimEnd('\') -ne [IO.Path]::GetFullPath((Join-Path $frontendContextRoot.Trim() 'frontend')).TrimEnd('\')) {
  throw 'Pinned frontend context must be the frontend directory of the requested Git checkout.'
}
$port = [int]$settings['OP41_LAB_BACKEND_HOST_PORT']
$frontPort = [int]$settings['OP41_LAB_FRONTEND_HOST_PORT']
$proxyPort = if ($settings.ContainsKey('OP41_LAB_PROXY_HOST_PORT')) { [int]$settings['OP41_LAB_PROXY_HOST_PORT'] } else { 3443 }
$httpsOrigin = if ($settings.ContainsKey('OP41_LAB_FRONTEND_ORIGIN')) { $settings['OP41_LAB_FRONTEND_ORIGIN'] } else { "https://localhost:$proxyPort" }
if ($proxyPort -lt 1024 -or $proxyPort -gt 65535) { throw 'Configured HTTPS proxy port is outside the permitted range.' }
if ($httpsOrigin -ne "https://localhost:$proxyPort") { throw 'Protected HTTPS origin does not match the configured loopback proxy port.' }
$ready = Invoke-WebRequest -Uri "http://127.0.0.1:$port/health/ready" -TimeoutSec 8 -SkipHttpErrorCheck
if ($ready.StatusCode -ne 200) { throw 'Frontend withheld because the backend is not ready.' }
$occupiedProxyPort = Get-NetTCPConnection -State Listen -LocalPort $proxyPort -ErrorAction SilentlyContinue
if ($occupiedProxyPort) { throw "Configured HTTPS proxy port $proxyPort is occupied; refusing to replace or reconfigure an existing listener." }
docker compose --env-file $composeEnv -f (Join-Path $scriptRoot 'compose.yaml') --profile frontend up -d --build frontend
if ($LASTEXITCODE -ne 0) { throw 'Frontend build/start failed.' }
$front = $null
$frontendDeadline = [DateTime]::UtcNow.AddSeconds(45)
do {
  try {
    $front = Invoke-WebRequest -Uri "http://127.0.0.1:$frontPort/" -TimeoutSec 8 -SkipHttpErrorCheck
    if ($front.StatusCode -eq 200) { break }
  } catch {
    # The container may be running while Next.js is still accepting its first host request.
  }
  Start-Sleep -Seconds 2
} while ([DateTime]::UtcNow -lt $frontendDeadline)
if (-not $front -or $front.StatusCode -ne 200) { throw 'Frontend did not return HTTP 200 before the bounded startup deadline.' }

$proxyScript = Join-Path $scriptRoot 'Local-Op41HttpsProxy.ps1'
$proxyHash = '3B229A993F3B245BF4F7905CB33E136227E8B84186162059FAA83D0B518EAEA5'
if (-not (Test-Path -LiteralPath $proxyScript -PathType Leaf)) { throw 'Reviewed normal-TLS proxy script is missing.' }
if ((Get-FileHash -LiteralPath $proxyScript -Algorithm SHA256).Hash -ne $proxyHash) { throw 'Normal-TLS proxy script differs from the reviewed Op41 SHA.' }
$existingProxy = Get-NetTCPConnection -State Listen -LocalPort $proxyPort -ErrorAction SilentlyContinue
if ($existingProxy) { throw "Configured HTTPS proxy port $proxyPort is occupied; refusing to replace or reconfigure an existing listener." }
$proxyProcess = Start-Process -FilePath 'C:/Program Files/PowerShell/7/pwsh.exe' -ArgumentList @('-NoLogo','-NoProfile','-File',$proxyScript,'-ListenPort',"$proxyPort",'-FrontendPort',"$frontPort",'-BackendProxyPort',"$port") -WindowStyle Hidden -PassThru
$deadline = [DateTime]::UtcNow.AddSeconds(30)
do {
  Start-Sleep -Milliseconds 500
  $proxy = Get-NetTCPConnection -State Listen -LocalPort $proxyPort -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -eq '127.0.0.1' }
  if ($proxy) { break }
  if ($proxyProcess.HasExited) { throw 'Reviewed TLS proxy process exited before binding.' }
} while ([DateTime]::UtcNow -lt $deadline)
if (-not $proxy) { throw "TLS proxy did not bind to 127.0.0.1:$proxyPort." }
$loginPage = Invoke-WebRequest -Uri "$httpsOrigin/login" -TimeoutSec 15 -SkipHttpErrorCheck
if ($loginPage.StatusCode -ne 200) { throw 'Normal-TLS /login smoke did not return HTTP 200.' }

$credentials = @{}
foreach ($line in Get-Content -LiteralPath $credentialPath) {
  if ($line -match '^([A-Z_]+)=(.*)$') { $credentials[$matches[1]] = $matches[2] }
}
$superSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$superBody = @{ email = $credentials['SUPER_ADMIN_EMAIL']; senha = $credentials['SUPER_ADMIN_PASSWORD'] } | ConvertTo-Json -Compress
$superLogin = Invoke-WebRequest -Uri "$httpsOrigin/api/auth/login" -Method Post -ContentType 'application/json' -Body $superBody -WebSession $superSession -TimeoutSec 20 -SkipHttpErrorCheck
if ($superLogin.StatusCode -ne 201) { throw 'SUPER_ADMIN login through normal-TLS BFF failed.' }
$superBff = Invoke-WebRequest -Uri "$httpsOrigin/api/proxy/auth/sessions" -WebSession $superSession -TimeoutSec 20 -SkipHttpErrorCheck
if ($superBff.StatusCode -ne 200) { throw 'Authenticated SUPER_ADMIN BFF request failed.' }

$apiAdminCredentialPath = Join-Path $SecretDirectory 'tenant-admin-api.txt'
if (-not (Test-Path -LiteralPath $apiAdminCredentialPath -PathType Leaf)) {
  & (Join-Path $scriptRoot 'Provision-Op41LabTenant.ps1') -SecretDirectory $SecretDirectory
}
Assert-ProtectedCredentialPath $apiAdminCredentialPath $false
$tenantAdminCredentials = @{}
foreach ($line in Get-Content -LiteralPath $apiAdminCredentialPath) {
  if ($line -match '^([A-Z_]+)=(.*)$') { $tenantAdminCredentials[$matches[1]] = $matches[2] }
}
$adminSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$adminBody = @{ email = $tenantAdminCredentials['ADMIN_EMAIL']; senha = $tenantAdminCredentials['ADMIN_PASSWORD'] } | ConvertTo-Json -Compress
$adminLogin = Invoke-WebRequest -Uri "$httpsOrigin/api/auth/login" -Method Post -ContentType 'application/json' -Headers @{ 'x-tenant-slug' = $tenantAdminCredentials['TENANT_SLUG'] } -Body $adminBody -WebSession $adminSession -TimeoutSec 20 -SkipHttpErrorCheck
if ($adminLogin.StatusCode -ne 201) { throw 'ADMIN login through normal-TLS BFF failed.' }
$adminBff = Invoke-WebRequest -Uri "$httpsOrigin/api/proxy/auth/sessions" -WebSession $adminSession -TimeoutSec 20 -SkipHttpErrorCheck
if ($adminBff.StatusCode -ne 200) { throw 'Authenticated ADMIN BFF request failed.' }

Write-Output "Frontend readiness: HTTP $($front.StatusCode) on loopback port $frontPort."
Write-Output "Normal-TLS proxy at 127.0.0.1:$($proxyPort): /login HTTP 200; SUPER_ADMIN and ADMIN BFF logins/sessions HTTP 200."
