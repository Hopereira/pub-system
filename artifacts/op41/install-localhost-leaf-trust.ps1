[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$expectedThumbprint = '3FE5EFBE4DE2CF1B635CEE5343B4921612A797E6'
$expectedSha256 = '6F5B9278840552C06B008240A143B2292F426C5FA4264D023CBE78EBF8140C9D'
$certificateFile = Join-Path $PSScriptRoot 'localhost-leaf-6F5B9278840552C0.cer'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Run this script from an elevated PowerShell window. It changes only LocalMachine\TrustedPeople.'
}
if (-not (Test-Path -LiteralPath $certificateFile -PathType Leaf)) {
  throw "Public certificate file is missing: $certificateFile"
}

$certificate = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new(
  [System.IO.File]::ReadAllBytes($certificateFile)
)
$actualSha256 = [Convert]::ToHexString(
  [Security.Cryptography.SHA256]::HashData($certificate.RawData)
)
$serverAuthOid = '1.3.6.1.5.5.7.3.1'
$ekuExtension = $certificate.Extensions |
  Where-Object { $_ -is [System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension] } |
  Select-Object -First 1
$basicConstraints = $certificate.Extensions |
  Where-Object { $_ -is [System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension] } |
  Select-Object -First 1
$sanExtension = $certificate.Extensions |
  Where-Object { $_ -is [System.Security.Cryptography.X509Certificates.X509SubjectAlternativeNameExtension] } |
  Select-Object -First 1
$ekuOids = @()
if ($ekuExtension) {
  $ekuOids = @($ekuExtension.EnhancedKeyUsages | ForEach-Object { $_.Value })
}
$dnsNames = @()
if ($sanExtension) {
  $dnsNames = @($sanExtension.EnumerateDnsNames())
}

if ($certificate.Thumbprint -ne $expectedThumbprint -or $actualSha256 -ne $expectedSha256) {
  throw 'Certificate fingerprint mismatch. No trust store was changed.'
}
if ($certificate.HasPrivateKey) {
  throw 'The artifact unexpectedly contains a private key. No trust store was changed.'
}
if ($certificate.Subject -ne 'CN=localhost' -or $certificate.Issuer -ne 'CN=localhost') {
  throw 'Certificate subject or issuer mismatch. No trust store was changed.'
}
if ($dnsNames -notcontains 'localhost') {
  throw 'Certificate SAN does not contain the DNS name localhost. No trust store was changed.'
}
if (-not $ekuExtension -or $ekuOids -notcontains $serverAuthOid) {
  throw 'Certificate lacks the TLS server-auth EKU. No trust store was changed.'
}
if (-not $basicConstraints -or $basicConstraints.CertificateAuthority) {
  throw 'Certificate is not a non-CA leaf. No trust store was changed.'
}
if ([DateTime]::UtcNow -lt $certificate.NotBefore.ToUniversalTime() -or
    [DateTime]::UtcNow -ge $certificate.NotAfter.ToUniversalTime()) {
  throw 'Certificate is outside its validity period. No trust store was changed.'
}

$existing = @(
  Get-ChildItem -LiteralPath 'Cert:\LocalMachine\TrustedPeople' |
    Where-Object { $_.Thumbprint -eq $expectedThumbprint }
)
if ($existing.Count -gt 0) {
  foreach ($item in $existing) {
    $itemSha256 = [Convert]::ToHexString(
      [Security.Cryptography.SHA256]::HashData($item.RawData)
    )
    if ($itemSha256 -ne $expectedSha256) {
      throw 'A certificate with the expected thumbprint but different bytes exists. No change made.'
    }
  }
  Write-Output 'The exact localhost leaf is already present in LocalMachine\TrustedPeople.'
  return
}

Import-Certificate -FilePath $certificateFile -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' | Out-Null
$installed = @(
  Get-ChildItem -LiteralPath 'Cert:\LocalMachine\TrustedPeople' |
    Where-Object { $_.Thumbprint -eq $expectedThumbprint }
)
if ($installed.Count -ne 1) {
  throw 'Post-import verification failed. Check LocalMachine\TrustedPeople manually.'
}
$installedSha256 = [Convert]::ToHexString(
  [Security.Cryptography.SHA256]::HashData($installed[0].RawData)
)
if ($installedSha256 -ne $expectedSha256) {
  throw 'Post-import SHA-256 mismatch. Do not use the HTTPS endpoint.'
}

Write-Output 'Installed the exact public localhost leaf in LocalMachine\TrustedPeople. No root store was changed.'
