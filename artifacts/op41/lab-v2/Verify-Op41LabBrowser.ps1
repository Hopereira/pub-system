[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$SecretDirectory)

$ErrorActionPreference = 'Stop'
$ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$systemSid = 'S-1-5-18'
$fullPath = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $SecretDirectory).Path)
$expectedRoot = [IO.Path]::GetFullPath((Join-Path $env:TEMP 'pubsystem-op41-lab-v2'))
$relativePath = [IO.Path]::GetRelativePath($expectedRoot, $fullPath)
if ($relativePath -notmatch '^op41-lab-v2-[a-f0-9]{10}$') { throw 'Refusing browser smoke outside the unique protected Op41 lab directory.' }

function Assert-ProtectedPath([string]$Path, [bool]$Directory) {
  if (-not (Test-Path -LiteralPath $Path)) { throw 'Protected browser smoke input is missing.' }
  $item = Get-Item -LiteralPath $Path -Force
  if (($Directory -and -not $item.PSIsContainer) -or (-not $Directory -and $item.PSIsContainer)) { throw 'Protected browser smoke input has an unexpected type.' }
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Protected browser smoke input cannot be a reparse point.' }
  $acl = Get-Acl -LiteralPath $Path
  if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $ownerSid) { throw 'Protected browser smoke input ACL or owner is unsafe.' }
  $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
  if ($rules.Count -ne 2) { throw 'Protected browser smoke ACL must contain only current user and SYSTEM.' }
  foreach ($rule in $rules) {
    if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or $rule.IsInherited -or $rule.IdentityReference.Value -notin @($ownerSid, $systemSid) -or (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) {
      throw 'Protected browser smoke ACL must grant full control only to current user and SYSTEM.'
    }
  }
}

Assert-ProtectedPath $fullPath $true
foreach ($name in @('backend.env', 'credentials.txt', 'tenant-admin-api.txt')) {
  Assert-ProtectedPath (Join-Path $fullPath $name) $false
}

$scriptPath = Join-Path $PSScriptRoot 'Verify-Op41LabBrowser.cjs'
if (-not (Test-Path -LiteralPath $scriptPath -PathType Leaf)) { throw 'Reviewed Playwright smoke script is missing.' }
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$nodeModule = Join-Path $repoRoot 'frontend/node_modules/playwright/package.json'
if (-not (Test-Path -LiteralPath $nodeModule -PathType Leaf)) { throw 'Playwright package is unavailable in frontend dependencies.' }

& node $scriptPath $fullPath
if ($LASTEXITCODE -ne 0) { throw 'Sanitized Playwright browser smoke failed; no credentials, cookies, or page content were emitted.' }
