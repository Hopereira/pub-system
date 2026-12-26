[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$expectedThumbprint = '3FE5EFBE4DE2CF1B635CEE5343B4921612A797E6'
$expectedSha256 = '6F5B9278840552C06B008240A143B2292F426C5FA4264D023CBE78EBF8140C9D'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Run this script from an elevated PowerShell window. It removes only the pinned leaf from LocalMachine\TrustedPeople.'
}

$existing = @(
  Get-ChildItem -LiteralPath 'Cert:\LocalMachine\TrustedPeople' |
    Where-Object { $_.Thumbprint -eq $expectedThumbprint }
)
if ($existing.Count -eq 0) {
  Write-Output 'The pinned localhost leaf is already absent from LocalMachine\TrustedPeople.'
  return
}
foreach ($item in $existing) {
  $actualSha256 = [Convert]::ToHexString(
    [Security.Cryptography.SHA256]::HashData($item.RawData)
  )
  if ($actualSha256 -ne $expectedSha256) {
    throw 'Fingerprint mismatch. No certificate was removed.'
  }
}

$confirmation = Read-Host 'Remove only the localhost leaf with the pinned SHA-256 from LocalMachine\TrustedPeople? Type REMOVE'
if ($confirmation -cne 'REMOVE') {
  Write-Output 'No certificate was removed.'
  return
}

Remove-Item -LiteralPath "Cert:\LocalMachine\TrustedPeople\$expectedThumbprint" -Confirm:$false
$remaining = @(
  Get-ChildItem -LiteralPath 'Cert:\LocalMachine\TrustedPeople' |
    Where-Object { $_.Thumbprint -eq $expectedThumbprint }
)
if ($remaining.Count -ne 0) {
  throw 'Post-removal verification failed. Check LocalMachine\TrustedPeople manually.'
}
Write-Output 'Removed only the pinned localhost leaf from LocalMachine\TrustedPeople. No root store was changed.'
