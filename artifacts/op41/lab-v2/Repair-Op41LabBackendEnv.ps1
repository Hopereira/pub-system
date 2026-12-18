[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$SecretDirectory)

$ErrorActionPreference = 'Stop'
$backendEnvPath = Join-Path $SecretDirectory 'backend.env'
if (-not (Test-Path -LiteralPath $backendEnvPath -PathType Leaf)) { throw 'Protected backend environment file not found.' }
foreach ($path in @($SecretDirectory, $backendEnvPath)) {
  $item = Get-Item -LiteralPath $path -Force
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Protected backend configuration cannot be a reparse point.' }
  $acl = Get-Acl -LiteralPath $path
  $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $ownerSid) { throw 'Protected backend configuration ACL or owner is unsafe; refusing repair.' }
  $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
  if ($rules.Count -ne 2) { throw 'Protected backend configuration ACL must contain only current user and SYSTEM.' }
  foreach ($rule in $rules) {
    if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or $rule.IsInherited -or $rule.IdentityReference.Value -notin @($ownerSid, 'S-1-5-18') -or (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) { throw 'Protected backend configuration ACL is unsafe; refusing repair.' }
  }
}

$lines = [IO.File]::ReadAllLines($backendEnvPath) | Where-Object { $_ -notmatch '^LOCAL_HTTPS_ORIGIN=' -and $_ -notmatch '^PUBLIC_COMANDA_TOKEN_SECRET=' }
$bytes = [byte[]]::new(64)
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$secret = [Convert]::ToHexString($bytes)
[Array]::Clear($bytes, 0, $bytes.Length)
$content = (@($lines) + "PUBLIC_COMANDA_TOKEN_SECRET=$secret") -join "`n"
$temporaryPath = Join-Path $SecretDirectory ('.backend-' + [Guid]::NewGuid().ToString('N') + '.tmp')
try {
  [IO.File]::WriteAllText($temporaryPath, $content + "`n", [Text.UTF8Encoding]::new($false))
  Set-Acl -LiteralPath $temporaryPath -AclObject (Get-Acl -LiteralPath $backendEnvPath)
  [IO.File]::Move($temporaryPath, $backendEnvPath, $true)
} finally {
  if (Test-Path -LiteralPath $temporaryPath) { Remove-Item -LiteralPath $temporaryPath -Force }
}
Write-Output 'Protected backend config repaired: unsupported origin removed; required synthetic token generated locally.'
