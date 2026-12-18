[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$SecretDirectory,
  [Parameter(Mandatory = $true)][string]$ExpectedConfigPath,
  [Parameter(Mandatory = $true)][ValidatePattern('^pubsystem-backend:op41-[a-z0-9-]+$')][string]$BackendImage,
  [Parameter(Mandatory = $true)][ValidatePattern('^sha256:[a-f0-9]{64}$')][string]$BackendImageId,
  [Parameter(Mandatory = $true)][ValidatePattern('^[a-f0-9]{40}$')][string]$BackendRevision,
  [Parameter(Mandatory = $true)][ValidatePattern('^[a-f0-9]{40}$')][string]$ExpectedCurrentRevision
)

$ErrorActionPreference = 'Stop'

if ($BackendImage -cne ('pubsystem-backend:op41-' + $BackendRevision.Substring(0, 8))) {
  throw 'Backend image tag must identify the requested immutable revision prefix.'
}

foreach ($pathValue in @($SecretDirectory, $ExpectedConfigPath)) {
  if (-not [IO.Path]::IsPathRooted($pathValue)) {
    throw 'Protected configuration paths must be absolute paths.'
  }
}

$inputDirectory = Get-Item -LiteralPath $SecretDirectory -Force
$expectedConfig = Get-Item -LiteralPath $ExpectedConfigPath -Force
if (-not $inputDirectory.PSIsContainer -or $expectedConfig.PSIsContainer) {
  throw 'Protected configuration destination must be an existing directory and config file.'
}
if ((($inputDirectory.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) -or
    (($expectedConfig.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0)) {
  throw 'Protected configuration path cannot be a reparse point.'
}
$directory = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $SecretDirectory).Path)
$configPath = Join-Path $directory 'compose.env'
$canonicalConfigPath = [IO.Path]::GetFullPath($configPath)
$expectedPath = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $ExpectedConfigPath).Path)
$profileListPath = 'SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\' +
  [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$machineKey = [Microsoft.Win32.RegistryKey]::OpenBaseKey(
  [Microsoft.Win32.RegistryHive]::LocalMachine,
  [Microsoft.Win32.RegistryView]::Registry64
)
try {
  $profileKey = $machineKey.OpenSubKey($profileListPath, $false)
  if ($null -eq $profileKey) { throw 'The current user profile registry entry is unavailable.' }
  try {
    $profileRoot = [string]$profileKey.GetValue(
      'ProfileImagePath',
      $null,
      [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames
    )
  } finally {
    $profileKey.Dispose()
  }
} finally {
  $machineKey.Dispose()
}
if ([string]::IsNullOrWhiteSpace($profileRoot) -or
    -not [IO.Path]::IsPathRooted($profileRoot) -or $profileRoot.Contains('%')) {
  throw 'The current user profile registry path is unavailable or invalid.'
}
$profileRoot = [IO.Path]::GetFullPath($profileRoot)
$protectedCloneDirectory = Join-Path $profileRoot 'AppData\Local\Temp\pubsystem-op41-lab-v2\op41-lab-v2-3cd5c45871'
$protectedConfigPath = [IO.Path]::GetFullPath((Join-Path $protectedCloneDirectory 'compose.env'))
if (-not [string]::Equals($canonicalConfigPath, $expectedPath, [StringComparison]::OrdinalIgnoreCase) -or
    -not [string]::Equals($canonicalConfigPath, $protectedConfigPath, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Protected configuration destination does not match the explicitly expected clone path.'
}

$imageIdentity = & docker image inspect $BackendImage --format '{{.Id}}|{{index .Config.Labels "org.opencontainers.image.revision"}}|{{.Config.User}}' 2>$null
if ($LASTEXITCODE -ne 0) { throw 'Backend image identity could not be verified locally.' }
$identityParts = (($imageIdentity -join '').Trim() -split '\|', 3)
if ($identityParts.Count -ne 3 -or
    $identityParts[0] -cne $BackendImageId -or
    $identityParts[1] -cne $BackendRevision -or
    $identityParts[2] -cne 'nestjs') {
  throw 'Local backend image ID, OCI revision, or non-root user does not match the requested candidate.'
}

function Assert-ProtectedAcl([string]$Path, [bool]$Directory) {
  $item = Get-Item -LiteralPath $Path -Force
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw 'Protected configuration path cannot be a reparse point.'
  }
  if (($Directory -and -not $item.PSIsContainer) -or (-not $Directory -and $item.PSIsContainer)) {
    throw 'Protected configuration path has an unexpected type.'
  }
  $acl = Get-Acl -LiteralPath $Path
  $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if (-not $acl.AreAccessRulesProtected -or
      $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $owner) {
    throw 'Protected configuration ACL or owner is unsafe.'
  }
  $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if ($rules.Count -ne 2) { throw 'Protected configuration ACL must contain only the current user and SYSTEM.' }
  $identities = @($rules | ForEach-Object { $_.IdentityReference.Value } | Sort-Object -Unique)
  if ($identities.Count -ne 2 -or $identities -notcontains $owner -or
      $identities -notcontains 'S-1-5-18' -or
      @($rules | Where-Object {
        $_.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or
        $_.FileSystemRights -ne [Security.AccessControl.FileSystemRights]::FullControl
      }).Count -ne 0) {
    throw 'Protected configuration ACL entries are not restricted to current user and SYSTEM.'
  }
  return $acl
}

if (($inputDirectory.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
  throw 'Protected configuration path cannot be a reparse point.'
}
$directoryAcl = Assert-ProtectedAcl $directory $true
$configAcl = Assert-ProtectedAcl $configPath $false
$configBytes = [IO.File]::ReadAllBytes($configPath)
$hasUtf8Bom = $configBytes.Length -ge 3 -and $configBytes[0] -eq 0xEF -and
  $configBytes[1] -eq 0xBB -and $configBytes[2] -eq 0xBF
$offset = if ($hasUtf8Bom) { 3 } else { 0 }
$strictUtf8 = [Text.UTF8Encoding]::new($false, $true)
$text = $strictUtf8.GetString($configBytes, $offset, $configBytes.Length - $offset)
$keys = @('OP41_BACKEND_IMAGE', 'OP41_BACKEND_IMAGE_ID', 'OP41_BACKEND_REVISION')
$values = @{
  OP41_BACKEND_IMAGE = $BackendImage
  OP41_BACKEND_IMAGE_ID = $BackendImageId
  OP41_BACKEND_REVISION = $BackendRevision
}
$lines = $text -split '\r?\n'
foreach ($key in $keys) {
  $matches = @($lines | Where-Object { $_ -match ('^' + [regex]::Escape($key) + '=') })
  if ($matches.Count -ne 1) { throw 'Expected exactly one backend image pin for each key.' }
}
$revisionLines = @($lines | Where-Object { $_ -match '^OP41_BACKEND_REVISION=' })
$currentRevision = $revisionLines[0].Substring('OP41_BACKEND_REVISION='.Length)
if ($currentRevision -ne $ExpectedCurrentRevision) { throw 'Protected backend revision changed since preflight.' }
$imageLines = @($lines | Where-Object { $_ -match '^OP41_BACKEND_IMAGE=' })
$currentImage = $imageLines[0].Substring('OP41_BACKEND_IMAGE='.Length)
if ($currentImage -notmatch '^pubsystem-backend:op41-[a-z0-9-]+$') { throw 'Existing backend image pin is malformed.' }
$imageIdLines = @($lines | Where-Object { $_ -match '^OP41_BACKEND_IMAGE_ID=' })
$currentImageId = $imageIdLines[0].Substring('OP41_BACKEND_IMAGE_ID='.Length)
if ($currentImageId -notmatch '^sha256:[a-f0-9]{64}$') { throw 'Existing backend image ID pin is malformed.' }

$updated = $text
foreach ($key in $keys) {
  $pattern = '(?m)^' + [regex]::Escape($key) + '=[^\r\n]*'
  $updated = [regex]::Replace($updated, $pattern, ($key + '=' + $values[$key]), 1)
}
$removePins = {
  param([string]$Value)
  [regex]::Replace($Value, '(?m)^OP41_BACKEND_(?:IMAGE|IMAGE_ID|REVISION)=.*(?:\r?\n)?', '')
}
if ((& $removePins $text) -cne (& $removePins $updated)) {
  throw 'Unexpected protected configuration change outside the three backend image pins.'
}

$tempPath = Join-Path $directory ('.compose.env.next-' + [guid]::NewGuid().ToString('N'))
$backupPath = Join-Path $directory ('.compose.env.previous-' + [guid]::NewGuid().ToString('N'))
$encoding = [Text.UTF8Encoding]::new($hasUtf8Bom)
$outputBytes = @()
if ($hasUtf8Bom) { $outputBytes += $encoding.GetPreamble() }
$outputBytes += $encoding.GetBytes($updated)
$stream = [IO.File]::Open($tempPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
$stream.Dispose()
Set-Acl -LiteralPath $tempPath -AclObject $configAcl
[void](Assert-ProtectedAcl $tempPath $false)
$stream = [IO.File]::Open($tempPath, [IO.FileMode]::Open, [IO.FileAccess]::Write, [IO.FileShare]::None)
try {
  $stream.SetLength(0)
  $stream.Write($outputBytes, 0, $outputBytes.Length)
  $stream.Flush($true)
} finally {
  $stream.Dispose()
}
if (-not $directoryAcl.AreAccessRulesProtected) { throw 'Protected directory ACL changed during the update.' }
if ([Convert]::ToBase64String($configBytes) -cne
    [Convert]::ToBase64String([IO.File]::ReadAllBytes($configPath))) {
  throw 'Protected configuration changed after preflight; update aborted.'
}
[void](Assert-ProtectedAcl $tempPath $false)
[IO.File]::Replace($tempPath, $configPath, $backupPath, $true)
$finalText = [IO.File]::ReadAllText($configPath)
foreach ($key in $keys) {
  if (@(($finalText -split '\r?\n') | Where-Object { $_ -ceq ($key + '=' + $values[$key]) }).Count -ne 1) {
    throw 'Updated protected backend image pins failed post-write verification.'
  }
}
[void](Assert-ProtectedAcl $configPath $false)
[void](Assert-ProtectedAcl $backupPath $false)
Write-Output 'OP41_BACKEND_IMAGE_PIN_UPDATE=PASS;keys=3;acl=verified;secrets=not_printed;backup=preserved'
