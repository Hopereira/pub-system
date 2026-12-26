$ErrorActionPreference = 'Stop'
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $scriptRoot 'Op41LabProxyConfig.ps1')

function Assert-Equal([object]$Actual, [object]$Expected, [string]$Name) {
  if ($Actual -ne $Expected) { throw "Static launcher test failed: $Name." }
}

$psFiles = @(Get-ChildItem -LiteralPath $scriptRoot -Filter '*.ps1' -File)
foreach ($file in $psFiles) {
  $tokens = $null
  $errors = $null
  [void][System.Management.Automation.Language.Parser]::ParseFile($file.FullName, [ref]$tokens, [ref]$errors)
  if ($errors.Count -gt 0) { throw "PowerShell parser failed for $($file.Name)." }
}

Assert-Equal (Resolve-Op41LabFrontendOrigin -ProxyPort 3443 -FrontendOrigin '') 'https://localhost:3443' 'default origin'
Assert-Equal (Resolve-Op41LabFrontendOrigin -ProxyPort 35443 -FrontendOrigin '') 'https://localhost:35443' 'custom origin'
Assert-Equal (Resolve-Op41LabFrontendOrigin -ProxyPort 35443 -FrontendOrigin 'https://localhost:35443') 'https://localhost:35443' 'explicit custom origin'

$mismatchRejected = $false
try { [void](Resolve-Op41LabFrontendOrigin -ProxyPort 35443 -FrontendOrigin 'https://localhost:3443') } catch { $mismatchRejected = $true }
if (-not $mismatchRejected) { throw 'Static launcher test failed: mismatched origin was accepted.' }
$nonCanonicalPortRejected = $false
try { [void](Resolve-Op41LabFrontendOrigin -ProxyPort 3443 -FrontendOrigin 'https://localhost:03443') } catch { $nonCanonicalPortRejected = $true }
if (-not $nonCanonicalPortRejected) { throw 'Static launcher test failed: non-canonical origin port was accepted.' }

$proxyPath = Join-Path $scriptRoot 'Local-Op41HttpsProxy.ps1'
$proxyText = Get-Content -LiteralPath $proxyPath -Raw
if ($proxyText -notmatch '\[ValidateRange\(1024,65535\)\]\[int\]\$ListenPort\s*=\s*3443' -or $proxyText -notmatch 'new TcpListener\(IPAddress\.Loopback, listenPort\)' -or $proxyText -notmatch 'IPAddress\.Loopback, isSocketIoPath \? backendProxyPort : frontendPort') {
  throw 'Static launcher test failed: proxy defaults, loopback bind, or parameterized upstream missing.'
}

$startPath = Join-Path $scriptRoot 'Start-Op41LabFrontend.ps1'
$stopPath = Join-Path $scriptRoot 'Stop-Op41Lab.ps1'
$provisionPath = Join-Path $scriptRoot 'Provision-Op41LabTenant.ps1'
$loginCheckPath = Join-Path $scriptRoot 'Check-Op41LabLogin.ps1'
$startText = Get-Content -LiteralPath $startPath -Raw
$stopText = Get-Content -LiteralPath $stopPath -Raw
$provisionText = Get-Content -LiteralPath $provisionPath -Raw
$loginCheckText = Get-Content -LiteralPath $loginCheckPath -Raw
$newText = Get-Content -LiteralPath (Join-Path $scriptRoot 'New-Op41Lab.ps1') -Raw
foreach ($entry in @(@{ Text = $startText; Name = 'frontend launcher' }, @{ Text = $stopText; Name = 'targeted stop' }, @{ Text = $provisionText; Name = 'tenant provisioner' })) {
  if ($entry.Text -notmatch 'Local-Op41HttpsProxy\.ps1' -or $entry.Text -notmatch '3B229A993F3B245BF4F7905CB33E136227E8B84186162059FAA83D0B518EAEA5') {
    throw "Static launcher test failed: $($entry.Name) does not pin the local proxy."
  }
}
if ($newText -notmatch 'OP41_LAB_PROXY_HOST_PORT=\$ProxyPort' -or $newText -notmatch 'OP41_LAB_FRONTEND_ORIGIN=\$FrontendOrigin' -or $startText -notmatch '127\.0\.0\.1:\$\(\$proxyPort\)' -or $startText -notmatch '\$httpsOrigin/api/auth/login' -or $stopText -notmatch '\$proxyPort' -or $provisionText -notmatch '\$proxyUri/api/auth/login' -or $loginCheckText -notmatch '\$frontendOrigin/api/auth/login' -or $loginCheckText -notmatch 'Resolve-Op41LabFrontendOrigin') {
  throw 'Static launcher test failed: proxy probes, BFF URLs, or stop do not use configured port.'
}
if ($provisionText -notmatch '\^\(\[A-Z0-9_\]\+\)=\(\.\*\)\$') { throw 'Static launcher test failed: provisioner cannot parse numeric-prefixed protected config keys.' }

$invalidProxyPortRejected = $false
try { & $proxyPath -ListenPort 3443 -FrontendPort 3443 -BackendProxyPort 3305 } catch { $invalidProxyPortRejected = $true }
if (-not $invalidProxyPortRejected) { throw 'Static launcher test failed: colliding listener/upstream ports were accepted.' }

$actualProxyHash = (Get-FileHash -LiteralPath $proxyPath -Algorithm SHA256).Hash
if ($actualProxyHash -ne '3B229A993F3B245BF4F7905CB33E136227E8B84186162059FAA83D0B518EAEA5') { throw 'Static launcher test failed: local proxy pin does not match its content.' }
Write-Output 'Launcher port parser/config tests PASS: defaults, custom localhost origin, mismatch rejection, loopback binding, upstreams, runtime URLs, stop pin, and port-collision guard.'
