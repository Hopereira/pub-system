[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$SecretDirectory,
  [Parameter(Mandatory = $true)][string]$BaseUrl
)

$ErrorActionPreference = 'Stop'
$expectedSecretDirectory = Join-Path $env:TEMP 'pubsystem-op41-lab-v2\op41-lab-v2-3cd5c45871'
$resolvedSecretDirectory = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $SecretDirectory).Path)
if ($resolvedSecretDirectory -ne [IO.Path]::GetFullPath($expectedSecretDirectory)) {
  throw 'Refusing browser verification outside the authorized isolated clone.'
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

$credentialPath = Join-Path $SecretDirectory 'credentials.txt'
Assert-ProtectedPath $SecretDirectory $true
Assert-ProtectedPath $credentialPath $false
$credentials = Read-ProtectedCredentials $credentialPath
if (-not $credentials['SUPER_ADMIN_EMAIL'] -or -not $credentials['SUPER_ADMIN_PASSWORD']) {
  $credentials.Clear()
  throw 'Existing clone-local SUPER_ADMIN fixture is unavailable.'
}

try {
  $browserScript = Join-Path $PSScriptRoot 'Verify-Op41CandidateAuthenticatedBrowser.cjs'
  if (-not (Test-Path -LiteralPath $browserScript -PathType Leaf)) { throw 'Sanitized candidate browser verifier is missing.' }
  $browserInput = @{
    baseUrl = $BaseUrl
    superAdminEmail = $credentials['SUPER_ADMIN_EMAIL']
    superAdminPassword = $credentials['SUPER_ADMIN_PASSWORD']
    admins = @()
  } | ConvertTo-Json -Depth 4 -Compress
  $browserOutput = $browserInput | & node $browserScript
  if ($LASTEXITCODE -ne 0) { throw 'Sanitized SUPER_ADMIN browser proof failed.' }
  Write-Output "SUPER_ADMIN_BROWSER_PROOF=$browserOutput"
} finally {
  $credentials.Clear()
  $browserInput = $null
  $browserOutput = $null
}
