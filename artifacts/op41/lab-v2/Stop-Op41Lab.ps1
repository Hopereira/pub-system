[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$SecretDirectory)

$ErrorActionPreference = 'Stop'
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$composeEnv = Join-Path $SecretDirectory 'compose.env'
foreach ($path in @($SecretDirectory, $composeEnv)) {
  if (-not (Test-Path -LiteralPath $path)) { throw 'Protected compose environment file or directory not found.' }
  $item = Get-Item -LiteralPath $path -Force
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0 -or ($path -eq $SecretDirectory -and -not $item.PSIsContainer) -or ($path -eq $composeEnv -and $item.PSIsContainer)) { throw 'Protected compose path has an unexpected type.' }
  $acl = Get-Acl -LiteralPath $path
  $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $ownerSid) { throw 'Protected compose path ACL or owner is unsafe; refusing stop.' }
  $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
  if ($rules.Count -ne 2) { throw 'Protected compose path ACL must contain only current user and SYSTEM.' }
  foreach ($rule in $rules) {
    if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or $rule.IsInherited -or $rule.IdentityReference.Value -notin @($ownerSid, 'S-1-5-18') -or (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) { throw 'Protected compose path ACL is unsafe; refusing stop.' }
  }
}
$settings = @{}
foreach ($line in Get-Content -LiteralPath $composeEnv) {
  if ($line -match '^([A-Z0-9_]+)=(.*)$') { $settings[$matches[1]] = $matches[2] }
}
$project = $settings['OP41_LAB_PROJECT']
if ($project -notmatch '^op41-lab-v2-[a-f0-9]{10}$') { throw 'Refusing to stop an unexpected Compose project.' }
$manifest = Join-Path $scriptRoot 'compose.yaml'
if (-not (Test-Path -LiteralPath $manifest -PathType Leaf)) { throw 'Lab manifest missing; refusing broad stop.' }
docker compose --env-file $composeEnv -f $manifest --profile frontend stop
if ($LASTEXITCODE -ne 0) { throw 'Targeted lab stop failed.' }
$proxyScript = Join-Path $scriptRoot 'Local-Op41HttpsProxy.ps1'
$proxyHash = '3B229A993F3B245BF4F7905CB33E136227E8B84186162059FAA83D0B518EAEA5'
$proxyPort = if ($settings.ContainsKey('OP41_LAB_PROXY_HOST_PORT')) { [int]$settings['OP41_LAB_PROXY_HOST_PORT'] } else { 3443 }
if ($proxyPort -lt 1024 -or $proxyPort -gt 65535) { throw 'Configured proxy port is outside the permitted range; refusing stop.' }
$proxyListeners = @(Get-NetTCPConnection -State Listen -LocalPort $proxyPort -ErrorAction SilentlyContinue)
if ($proxyListeners.Count -gt 0) {
  if ($proxyListeners.Count -ne 1 -or $proxyListeners[0].LocalAddress -ne '127.0.0.1') { throw "Port $proxyPort listener is ambiguous or non-loopback; refusing to stop it." }
  if (-not (Test-Path -LiteralPath $proxyScript -PathType Leaf) -or (Get-FileHash -LiteralPath $proxyScript -Algorithm SHA256).Hash -ne $proxyHash) { throw 'Pinned TLS proxy script is missing or changed; refusing to stop the listener.' }
  $proxyProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$($proxyListeners[0].OwningProcess)"
  $expectedExecutable = 'C:\Program Files\PowerShell\7\pwsh.exe'
  $expectedProxyInvocation = "-ListenPort $proxyPort"
  if (-not $proxyProcess -or $proxyProcess.ExecutablePath -ne $expectedExecutable -or $proxyProcess.CommandLine.IndexOf($proxyScript, [StringComparison]::OrdinalIgnoreCase) -lt 0 -or $proxyProcess.CommandLine.IndexOf($expectedProxyInvocation, [StringComparison]::OrdinalIgnoreCase) -lt 0) { throw "Port $proxyPort listener is not the pinned Op41 proxy; refusing to stop it." }
  $proxyOwner = Invoke-CimMethod -InputObject $proxyProcess -MethodName GetOwnerSid
  if ($proxyOwner.ReturnValue -ne 0 -or $proxyOwner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) { throw "Port $proxyPort proxy belongs to another user; refusing to stop it." }
  Stop-Process -Id $proxyProcess.ProcessId -ErrorAction Stop
  Wait-Process -Id $proxyProcess.ProcessId -Timeout 10 -ErrorAction SilentlyContinue
}
Write-Output "Stopped only $project services; named volumes, old labs, networks, and containers were not removed."
Write-Output 'Stopped the pinned loopback TLS proxy when it was owned by this user; unrelated listeners were left untouched.'
