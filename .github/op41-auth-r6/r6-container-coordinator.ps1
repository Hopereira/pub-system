param(
  [ValidateSet('selftest', 'build', 'run', 'preflight')]
  [string]$Mode = 'selftest',
  [string]$RunId,
  [string]$CandidateRoot = $env:OP41_R6_CANDIDATE_ROOT,
  [string]$ExpectedSourceSha = '066d4ad944364ea9dbcb5f49e72bc3aac53ac4d9',
  [string]$SimulateRuntimeFailureStage,
  [switch]$Gate7Reviewed,
  [switch]$BuildAuthorized,
  [switch]$Execute
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PSNativeCommandUseErrorActionPreference = $false

$ArtifactRoot = $PSScriptRoot
$DockerContext = 'default'
$AllowedDockerEndpoints = @('unix:///var/run/docker.sock', 'npipe:////./pipe/docker_engine')
$AllowedBuildxVersions = @('v0.38.1', 'v0.39.1')
$BuildxVersion = $null
$FailureStage = 'startup'
$BuildFailureCategory = 'unclassified'
$BuildFailureOutputSha256 = $null
$RuntimeEvidenceHashes = @{}
$RuntimeFailureStages = @('review', 'runid', 'candidate', 'docker_context', 'capacity', 'image', 'build_manifest', 'runner_identity', 'network_name_list', 'container_name_check', 'docker_network_list', 'docker_network_inspect', 'host_route_inventory', 'subnet_selection', 'address_plan', 'random_material', 'evidence_directory', 'network_create', 'postgres_start', 'postgres_ready', 'redis_start', 'redis_ready', 'role_setup', 'migration_seed', 'runtime_grants', 'app_module', 'network_membership', 'evidence_copy')
$Backend = if ($CandidateRoot) { Join-Path $CandidateRoot 'backend' } else { $null }
$ExpectedLockSha = '5036C195AE423C6BEBEBD6510DB65FB3498AB5BDD1370BC2E9BFF650DD23FBFC'
$NodeBase = 'public.ecr.aws/docker/library/node@sha256:afdf98210b07b586eb71fa22ba2e432e058e4cd1304d31ed60888755b8c865fb'
$PostgresImage = 'public.ecr.aws/docker/library/postgres@sha256:66b6a97eac1771fc78bd201b918b4253859f436c6913aeede97bd5366cce89ae'
$RedisImage = 'public.ecr.aws/docker/library/redis@sha256:b1addbe72465a718643cff9e60a58e6df1841e29d6d7d60c9a85d8d72f08d1a7'
$ReviewFile = Join-Path $ArtifactRoot 'r6-container-gate7-review.json'
$FreezeFile = Join-Path $ArtifactRoot 'r6-container-freeze-manifest.json'
$Dockerfile = Join-Path $ArtifactRoot 'r6-container.Dockerfile'
$Runner = Join-Path $ArtifactRoot 'r6-container-runner.mjs'
$RedisRelay = Join-Path $ArtifactRoot 'r6-container-redis-relay.mjs'
$Guard = Join-Path $ArtifactRoot 'r6-container-egress-guard.cjs'
$Selftest = Join-Path $ArtifactRoot 'r6-container-selftest.mjs'
$WorkflowPath = Join-Path (Split-Path -Parent $ArtifactRoot) 'workflows/op41-auth-r6-isolated.yml'
$DockerExe = (Get-Command docker -ErrorAction Stop).Source
$NodeExe = (Get-Command node -ErrorAction Stop).Source
$Created = [ordered]@{ network = $null; pg = $null; redis = $null; migration = $null; app = $null }
$DockerEnvironmentNames = @('DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_TLS_VERIFY', 'DOCKER_CERT_PATH')
$SavedDockerEnvironment = @{}

function Stop-R6([string]$Message) {
  throw "OP41 r6 container coordinator refused: $Message"
}

function Get-Sha256([string]$Path) {
  return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToUpperInvariant()
}

function Get-MinimalDockerEnvironment {
  $names = @('PATH', 'HOME', 'LANG', 'SystemRoot', 'WINDIR', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'ProgramFiles')
  $result = @{}
  foreach ($name in $names) {
    $value = [Environment]::GetEnvironmentVariable($name, 'Process')
    if ($value) { $result[$name] = $value }
  }
  return $result
}

function Invoke-Process([string]$File, [string[]]$Arguments, [string]$InputText = $null, [int]$TimeoutSeconds = 300, [hashtable]$ExtraEnvironment = $null) {
  $start = [System.Diagnostics.ProcessStartInfo]::new()
  $start.FileName = $File
  $start.WorkingDirectory = $ArtifactRoot
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $start.RedirectStandardInput = $true
  $start.RedirectStandardOutput = $true
  $start.RedirectStandardError = $true
  if (-not ($start.GetType().GetProperty('ArgumentList'))) {
    Stop-R6 'PowerShell/.NET lacks ProcessStartInfo.ArgumentList; refusing unsafe command quoting.'
  }
  foreach ($argument in $Arguments) { [void]$start.ArgumentList.Add([string]$argument) }
  foreach ($name in @($start.Environment.Keys)) { $start.Environment.Remove($name) }
  foreach ($entry in (Get-MinimalDockerEnvironment).GetEnumerator()) { $start.Environment[$entry.Key] = $entry.Value }
  foreach ($name in $DockerEnvironmentNames) { $start.Environment.Remove($name) }
  if ($ExtraEnvironment) {
    foreach ($entry in $ExtraEnvironment.GetEnumerator()) {
      if ($entry.Key -ne 'POSTGRES_PASSWORD' -or [string]::IsNullOrEmpty([string]$entry.Value)) {
        Stop-R6 'only the ephemeral PostgreSQL bootstrap password may enter the Docker client environment.'
      }
      $start.Environment[$entry.Key] = [string]$entry.Value
    }
  }

  $process = [System.Diagnostics.Process]::new()
  $process.StartInfo = $start
  if (-not $process.Start()) { Stop-R6 'process did not start.' }
  $stdoutTask = $process.StandardOutput.ReadToEndAsync()
  $stderrTask = $process.StandardError.ReadToEndAsync()
  if ($null -ne $InputText) {
    $process.StandardInput.Write($InputText)
    $process.StandardInput.Close()
  } else {
    $process.StandardInput.Close()
  }
  if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
    try { $process.Kill($true) } catch { }
    Stop-R6 'local process timed out; output was suppressed.'
  }
  $stdout = $stdoutTask.GetAwaiter().GetResult()
  $stderr = $stderrTask.GetAwaiter().GetResult()
  return [PSCustomObject]@{ ExitCode = $process.ExitCode; StdOut = $stdout; StdErr = $stderr }
}

function Get-SafeBuildFailureCategory([string]$RawOutput) {
  if ($RawOutput -match '(?i)unauthorized|authentication required|pull access denied|denied: requested access|authentication failure') { return 'registry_auth' }
  if ($RawOutput -match '(?i)no space left|insufficient disk|disk quota exceeded|not enough space') { return 'disk' }
  if ($RawOutput -match '(?i)out of memory|oom-kill|cannot allocate memory|memory limit exceeded|exit code:? 137') { return 'memory' }
  if ($RawOutput -match '(?i)network is unreachable|could not resolve|temporary failure in name resolution|connection timed out|connection reset|tls handshake timeout|econnreset|enotfound|etimedout|i/o timeout') { return 'network' }
  if ($RawOutput -match '(?i)apk add|unable to select packages|apk:.*unable') { return 'apk_install' }
  if ($RawOutput -match '(?i)npm (?:err|error)|npm ci|npm install') { return 'npm_install' }
  if ($RawOutput -match '(?i)failed to solve|failed to compute cache key|failed to read dockerfile|copy failed|failed to calculate checksum|dockerfile.*not found') { return 'dockerfile_or_context' }
  return 'unclassified'
}

function Invoke-Docker([string[]]$Arguments, [string]$Label, [string]$InputText = $null, [int]$TimeoutSeconds = 300, [hashtable]$ProcessEnvironment = $null) {
  $result = Invoke-Process $DockerExe (@('--context', $DockerContext) + $Arguments) $InputText $TimeoutSeconds $ProcessEnvironment
  if ($result.ExitCode -ne 0) {
    $raw = $result.StdOut + "`n" + $result.StdErr
    $sha = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($raw)))
    if ($Label -eq 'isolated runner image build' -and $Arguments.Count -gt 0 -and $Arguments[0] -eq 'build') {
      $script:BuildFailureCategory = Get-SafeBuildFailureCategory $raw
      $script:BuildFailureOutputSha256 = $sha
    }
    Stop-R6 "$Label failed; raw output suppressed (sha256=$sha)."
  }
  return $result.StdOut.Trim()
}

function Assert-DockerContext {
  $name = Invoke-Docker @('context', 'inspect', '--format={{.Name}}', $DockerContext) 'Docker context name check'
  $endpoint = Invoke-Docker @('context', 'inspect', '--format={{.Endpoints.docker.Host}}', $DockerContext) 'Docker endpoint check'
  if ($name -ne 'default' -or $endpoint -notin $AllowedDockerEndpoints) {
    Stop-R6 'Docker context/endpoint is outside the fixed local socket allowlist.'
  }
  $daemon = Invoke-Docker @('version', '--format={{.Server.Version}}|{{.Server.Os}}|{{.Server.Arch}}') 'Docker server identity check'
  $daemonParts = $daemon.Split('|')
  if ($daemonParts.Count -ne 3 -or $daemonParts[1] -ne 'linux' -or $daemonParts[2] -notin @('amd64', 'x86_64')) {
    Stop-R6 'Docker server must be Linux/amd64 for the frozen runner images.'
  }
  if ($daemonParts[0] -notmatch '^(\d+\.\d+\.\d+)') { Stop-R6 'Docker Engine version is not parseable.' }
  if ([version]$Matches[1] -lt [version]'29.9.3') { Stop-R6 'Docker Engine 29.9.3 or newer is required for isolated bridge gateway mode.' }
  $client = Invoke-Docker @('version', '--format={{.Client.Os}}|{{.Client.Arch}}') 'Docker client identity check'
  $clientParts = $client.Split('|')
  $expectedClientOs = if ($IsWindows) { 'windows' } else { 'linux' }
  if ($clientParts.Count -ne 2 -or $clientParts[0] -ne $expectedClientOs -or $clientParts[1] -notin @('amd64', 'x86_64')) {
    Stop-R6 'Docker client platform does not match the local coordinator host.'
  }
  $buildxOutput = Invoke-Docker @('buildx', 'version') 'Buildx version check'
  if ($buildxOutput -notmatch '(?m)^github\.com/docker/buildx (?<version>v\d+\.\d+\.\d+)\b') {
    Stop-R6 'Docker Buildx version output is not parseable.'
  }
  $script:BuildxVersion = $Matches['version']
  if ($script:BuildxVersion -notin $AllowedBuildxVersions) { Stop-R6 'Docker Buildx version is outside the reviewed local/hosted allowlist.' }
}

function Assert-Candidate {
  $safeDirectory = [IO.Path]::GetFullPath($CandidateRoot).Replace('\', '/')
  $headOutput = @(& git -c "safe.directory=$safeDirectory" -C $Backend rev-parse HEAD 2>$null)
  $headExitCode = $LASTEXITCODE
  $head = ($headOutput | Select-Object -First 1).Trim()
  if ($headExitCode -ne 0 -or $head -ne $ExpectedSourceSha) { Stop-R6 'candidate source SHA changed.' }
  $status = @(& git -c "safe.directory=$safeDirectory" -C $Backend status --porcelain 2>$null)
  $statusExitCode = $LASTEXITCODE
  if ($statusExitCode -ne 0 -or $status.Count -ne 0) { Stop-R6 'candidate worktree is not clean.' }
  if (Test-Path -LiteralPath (Join-Path $Backend '.env')) { Stop-R6 'candidate .env exists; it will not be copied or inspected.' }
  if ((Get-Sha256 (Join-Path $Backend 'package-lock.json')) -ne $ExpectedLockSha) { Stop-R6 'candidate lockfile SHA changed.' }
  foreach ($path in @('package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.build.json', 'src', 'test')) {
    if (-not (Test-Path -LiteralPath (Join-Path $Backend $path))) { Stop-R6 "required build-context path is missing: $path" }
  }
}

function Assert-LocalImage([string]$Reference, [string]$Label) {
  $image = Invoke-Docker @('image', 'inspect', '--format={{.Id}}|{{json .RepoDigests}}|{{.Os}}|{{.Architecture}}', $Reference) "$Label local image check"
  $parts = $image.Trim() -split '\|', 4
  if ($parts.Count -ne 4 -or $parts[0] -notmatch '^sha256:[0-9a-f]{64}$' -or $parts[2] -ne 'linux' -or $parts[3] -ne 'amd64') { Stop-R6 "$Label image identity/platform metadata is invalid." }
  try { $repoDigests = @($parts[1] | ConvertFrom-Json -ErrorAction Stop) } catch { Stop-R6 "$Label image repository digest metadata is invalid." }
  if ($repoDigests -notcontains $Reference) { Stop-R6 "$Label image repository digest differs from the pinned linux/amd64 reference." }
  return $parts[0]
}

function Convert-IPv4ToUInt64([string]$Address) {
  $parts = $Address.Split('.')
  if ($parts.Count -ne 4) { Stop-R6 'invalid IPv4 address in subnet preflight.' }
  $number = [uint64]0
  foreach ($part in $parts) {
    if ($part -notmatch '^(0|[1-9][0-9]{0,2})$' -or [int]$part -gt 255) { Stop-R6 'invalid IPv4 octet in subnet preflight.' }
    $number = ($number -shl 8) -bor [uint64][int]$part
  }
  return $number
}

function Get-CidrBounds([string]$Cidr) {
  $parts = $Cidr.Split('/')
  if ($parts.Count -ne 2) { Stop-R6 'invalid CIDR in network overlap preflight.' }
  $prefix = [int]$parts[1]
  if ($prefix -lt 1 -or $prefix -gt 32) { Stop-R6 'invalid CIDR prefix in network overlap preflight.' }
  $address = Convert-IPv4ToUInt64 $parts[0]
  $mask = ([uint64]0xFFFFFFFF -shl (32 - $prefix)) -band [uint64]0xFFFFFFFF
  $start = $address -band $mask
  $size = [uint64][Math]::Pow(2, 32 - $prefix)
  return [PSCustomObject]@{ Start = $start; End = ($start + $size - 1) }
}

function Test-CidrOverlap([string]$Left, [string]$Right) {
  $a = Get-CidrBounds $Left
  $b = Get-CidrBounds $Right
  return ($a.Start -le $b.End -and $b.Start -le $a.End)
}

function Convert-UInt64ToIPv4([uint64]$Number) {
  return '{0}.{1}.{2}.{3}' -f (($Number -shr 24) -band 255), (($Number -shr 16) -band 255), (($Number -shr 8) -band 255), ($Number -band 255)
}

function Get-UsedCidrs {
  $used = [System.Collections.Generic.List[string]]::new()
  $script:FailureStage = 'docker_network_list'
  $networkIds = (Invoke-Docker @('network', 'ls', '-q') 'Docker network list').Split([Environment]::NewLine, [StringSplitOptions]::RemoveEmptyEntries)
  $script:FailureStage = 'docker_network_inspect'
  foreach ($id in $networkIds) {
    $raw = Invoke-Docker @('network', 'inspect', '--format={{json .IPAM.Config}}', $id) 'Docker network subnet query'
    if ($raw -and $raw -ne 'null') {
      foreach ($config in @($raw | ConvertFrom-Json)) {
        if ($config.Subnet) { $used.Add([string]$config.Subnet) }
      }
    }
  }
  $script:FailureStage = 'host_route_inventory'
  if ($IsWindows) {
    $routes = @(Get-NetRoute -AddressFamily IPv4 -ErrorAction Stop | Where-Object { $_.DestinationPrefix -and $_.DestinationPrefix -notlike '0.0.0.0/0' })
    foreach ($route in $routes) {
      if ($route.DestinationPrefix -match '^\d{1,3}(?:\.\d{1,3}){3}/\d{1,2}$') { $used.Add([string]$route.DestinationPrefix) }
    }
  } else {
    $routeJson = Invoke-Process 'ip' @('-json', '-4', 'route', 'show') $null 30
    if ($routeJson.ExitCode -ne 0) { Stop-R6 'host IPv4 route preflight failed.' }
    foreach ($route in @($routeJson.StdOut | ConvertFrom-Json)) {
      $destination = [string]$route.dst
      if ($destination -match '^\d{1,3}(?:\.\d{1,3}){3}/\d{1,2}$') { $used.Add($destination) }
      elseif ($destination -match '^\d{1,3}(?:\.\d{1,3}){3}$') { $used.Add("$destination/32") }
    }
  }
  return ,$used.ToArray()
}

function Select-NonOverlappingSubnet {
  $used = @(Get-UsedCidrs)
  $script:FailureStage = 'subnet_selection'
  $candidates = @('172.29.240.0/28', '172.29.240.16/28', '172.29.240.32/28', '172.29.240.48/28', '172.29.240.64/28', '172.29.240.80/28')
  foreach ($candidate in $candidates) {
    $overlaps = $false
    foreach ($existing in $used) {
      if (Test-CidrOverlap $candidate $existing) { $overlaps = $true; break }
    }
    if (-not $overlaps) { return $candidate }
  }
  Stop-R6 'all pinned synthetic subnets overlap an active Docker network or host route.'
}

function Get-AddressInSubnet([string]$Subnet, [int]$Offset) {
  $base = $Subnet.Split('/')[0]
  return Convert-UInt64ToIPv4 ((Convert-IPv4ToUInt64 $base) + [uint64]$Offset)
}

function Assert-Resources([string]$Purpose) {
  $dockerMemory = [uint64](Invoke-Docker @('info', '--format={{.MemTotal}}') 'Docker memory preflight')
  if ($IsWindows) {
    $os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
    $hostFree = [uint64]$os.FreePhysicalMemory * 1024
  } else {
    $memInfo = [IO.File]::ReadAllText('/proc/meminfo')
    if ($memInfo -notmatch '(?m)^MemAvailable:\s+(\d+)\s+kB$') { Stop-R6 'host available memory could not be measured.' }
    $hostFree = [uint64]$Matches[1] * 1024
  }
  $minimum = if ($Purpose -eq 'build') { [uint64]4GB } else { [uint64]6GB }
  if ($dockerMemory -lt $minimum -or $hostFree -lt $minimum) { Stop-R6 "available memory is below the $Purpose threshold." }
}

function Get-RunName([string]$Suffix) { return "op41-auth-r6-$RunId-$Suffix" }

function Assert-NamesUnused([string]$NetworkName, [string[]]$ContainerNames) {
  $script:FailureStage = 'network_name_list'
  $networks = Invoke-Docker @('network', 'ls', '--format={{.Name}}') 'network name collision check'
  if ($networks.Split([Environment]::NewLine) -contains $NetworkName) { Stop-R6 'planned network name already exists; preserving it.' }
  foreach ($name in $ContainerNames) {
    $script:FailureStage = 'container_name_check'
    $found = Invoke-Docker @('ps', '-aq', '--filter', "name=^/$name$") 'container name collision check'
    if ($found) { Stop-R6 'planned container name already exists; preserving it.' }
  }
}

function Invoke-NetworkPreflight {
  $script:FailureStage = 'review'
  Assert-ReviewManifest
  $script:FailureStage = 'runid'
  if (-not $RunId -or $RunId -notmatch '^[a-f0-9]{10}$') { Stop-R6 'preflight requires a unique ten-hex RunId.' }
  $script:FailureStage = 'docker_context'
  Assert-DockerContext
  $script:FailureStage = 'candidate'
  Assert-Candidate

  $script:FailureStage = 'network_name_list'
  $networkName = Get-RunName 'net'
  $containerNames = @((Get-RunName 'pg'), (Get-RunName 'redis'), (Get-RunName 'migration'), (Get-RunName 'app'))
  Assert-NamesUnused -NetworkName $networkName -ContainerNames $containerNames
  $subnet = Select-NonOverlappingSubnet
  $script:FailureStage = 'address_plan'
  foreach ($offset in @(2, 3, 4, 5)) { $null = Get-AddressInSubnet $subnet $offset }

  $diagnosticSuffix = [Guid]::NewGuid().ToString('N')
  $diagnosticPath = Join-Path $ArtifactRoot "r6-preflight-diagnostic-$diagnosticSuffix.json"
  $diagnostic = [ordered]@{
    mode = 'preflight'; stage = 'complete'; category = 'preflight'; exitCode = 0
    candidateSha = $ExpectedSourceSha; lockSha256 = $ExpectedLockSha
    preflightResult = 'PASSED'; networkOrContainerCreated = $false
    recordedAtUtc = [DateTime]::UtcNow.ToString('o')
  }
  [IO.File]::WriteAllText($diagnosticPath, ($diagnostic | ConvertTo-Json -Depth 4) + "`n")
  Write-Output 'R6 diagnostic network preflight passed; no network or container was created.'
}

function Assert-RuntimeReviewScope([object]$Review) {
  if ($Review.runtimeApproved -ne $true -or $Review.approvalScope -ne 'RUNTIME_R6') {
    Stop-R6 'runtime requires explicit runtimeApproved=true and approvalScope=RUNTIME_R6.'
  }
}

function Assert-ReviewManifest {
  if (-not $Gate7Reviewed -or -not (Test-Path -LiteralPath $ReviewFile -PathType Leaf)) {
    Stop-R6 'Gate7 review manifest and explicit -Gate7Reviewed flag are required.'
  }
  $review = Get-Content -LiteralPath $ReviewFile -Raw | ConvertFrom-Json
  if ($review.status -ne 'APPROVED' -or $review.candidateSha -ne $ExpectedSourceSha -or $review.lockSha256 -ne $ExpectedLockSha) {
    Stop-R6 'Gate7 review manifest does not approve this candidate/lock.'
  }
  if ($Mode -eq 'run') { Assert-RuntimeReviewScope $review }
  if (-not (Test-Path -LiteralPath $FreezeFile -PathType Leaf)) { Stop-R6 'frozen candidate manifest is missing.' }
  $freeze = Get-Content -LiteralPath $FreezeFile -Raw | ConvertFrom-Json
  if ($freeze.candidate.commit -ne $ExpectedSourceSha -or $freeze.candidate.lockSha256 -ne $ExpectedLockSha) {
    Stop-R6 'frozen candidate manifest does not match the allowlisted candidate/lock.'
  }
  $files = @{
    'r6-container.Dockerfile' = $Dockerfile
    'r6-container-runner.mjs' = $Runner
    'r6-container-redis-relay.mjs' = $RedisRelay
    'r6-redis-relay.mjs' = (Join-Path $ArtifactRoot 'r6-redis-relay.mjs')
    'r6-container-egress-guard.cjs' = $Guard
    'r6-container-coordinator.ps1' = $PSCommandPath
    'r6-container-selftest.mjs' = $Selftest
    'op41-auth-r6-isolated.yml' = $WorkflowPath
    'r6-container-HANDOFF.md' = (Join-Path $ArtifactRoot 'r6-container-HANDOFF.md')
  }
  foreach ($entry in $files.GetEnumerator()) {
    $actualHash = Get-Sha256 $entry.Value
    if ($review.fileSha256.($entry.Key) -ne $actualHash -or $freeze.files.($entry.Key) -ne $actualHash) {
      Stop-R6 "Gate7 hash does not match frozen file $($entry.Key)."
    }
  }
}

function New-BuildContext([string]$ContextPath) {
  if (Test-Path -LiteralPath $ContextPath) { Stop-R6 'build context path already exists; preserving it.' }
  $backendContext = Join-Path $ContextPath 'backend'
  New-Item -ItemType Directory -Path $backendContext -Force | Out-Null
  foreach ($file in @('package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.build.json')) {
    Copy-Item -LiteralPath (Join-Path $Backend $file) -Destination $backendContext
  }
  Copy-Item -LiteralPath (Join-Path $Backend 'src') -Destination $backendContext -Recurse
  $testContext = Join-Path $backendContext 'test'
  foreach ($testFile in @(
    'jest-e2e.json',
    'auth-socket-session.synthetic.e2e-spec.ts',
    'helpers/assert-safe-test-database.ts'
  )) {
    $source = Join-Path (Join-Path $Backend 'test') $testFile
    $destination = Join-Path $testContext $testFile
    $destinationDirectory = Split-Path -Parent $destination
    if (-not (Test-Path -LiteralPath $destinationDirectory)) {
      New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null
    }
    Copy-Item -LiteralPath $source -Destination $destination
  }
  foreach ($file in @($Dockerfile, $Runner, $RedisRelay, $Guard, (Join-Path $ArtifactRoot 'r6-redis-relay.mjs'))) {
    Copy-Item -LiteralPath $file -Destination $ContextPath
  }
  [IO.File]::WriteAllText((Join-Path $ContextPath '.dockerignore'), ".git`nnode_modules`n.env`n.env.*`ndist`ncoverage`n")
}

function Assert-Container([string]$ContainerId, [string]$NetworkName, [string]$ExpectedIp, [uint64]$MemoryBytes, [uint64]$NanoCpus) {
  $raw = Invoke-Docker @('inspect', $ContainerId) 'container isolation inspection'
  $container = @($raw | ConvertFrom-Json)[0]
  if ($container.HostConfig.NetworkMode -ne $NetworkName) { Stop-R6 'container has an unexpected network mode.' }
  if ($container.HostConfig.PortBindings -and $container.HostConfig.PortBindings.PSObject.Properties.Count -gt 0) { Stop-R6 'container unexpectedly publishes a host port.' }
  $portProperties = @()
  if ($null -ne $container.NetworkSettings.Ports) { $portProperties = @($container.NetworkSettings.Ports.PSObject.Properties) }
  foreach ($port in $portProperties) {
    if ($port.Value) { Stop-R6 'container has a published port binding.' }
  }
  if (@($container.HostConfig.Binds).Count -gt 0) { Stop-R6 'container unexpectedly has a bind mount.' }
  if (@($container.HostConfig.ExtraHosts).Count -gt 0 -or $container.HostConfig.Privileged -or @($container.HostConfig.CapAdd).Count -gt 0) { Stop-R6 'container has an unsafe host integration.' }
  $networkNames = @($container.NetworkSettings.Networks.PSObject.Properties.Name)
  if ($networkNames.Count -ne 1 -or $networkNames[0] -ne $NetworkName) { Stop-R6 'container is attached to more than the single isolated network.' }
  if ($container.NetworkSettings.Networks.$NetworkName.IPAddress -ne $ExpectedIp) { Stop-R6 'container IP differs from the pinned address.' }
  foreach ($mount in @($container.Mounts)) {
    if ($mount.Type -ne 'tmpfs' -or $mount.Destination -eq '/var/run/docker.sock') { Stop-R6 'container acquired a non-tmpfs mount or Docker socket.' }
  }
  if ([uint64]$container.HostConfig.Memory -ne $MemoryBytes -or [uint64]$container.HostConfig.NanoCpus -ne $NanoCpus) {
    Stop-R6 'container resource limits differ from the approved plan.'
  }
}

function Assert-NoPostgresAdminCredential([string]$ContainerId) {
  $raw = Invoke-Docker @('inspect', $ContainerId) 'non-admin container credential separation check'
  $container = @($raw | ConvertFrom-Json)[0]
  $adminEntries = @($container.Config.Env | Where-Object { $_ -match '^(POSTGRES_PASSWORD|POSTGRES_HOST_AUTH_METHOD|POSTGRES_INITDB_ARGS)=' })
  if ($adminEntries.Count -gt 0) { Stop-R6 'PostgreSQL bootstrap credential/auth settings leaked into a non-PostgreSQL container.' }
}

function Assert-NetworkMembership([string]$NetworkId, [string]$NetworkName, [string[]]$ExpectedContainerIds, [string]$ExpectedSubnet) {
  $raw = Invoke-Docker @('network', 'inspect', $NetworkId) 'final internal network inspection'
  $network = @($raw | ConvertFrom-Json)[0]
  if (
    $network.Name -ne $NetworkName || -not $network.Internal || $network.EnableIPv6 ||
    $network.IPAM.Config[0].Subnet -ne $ExpectedSubnet ||
    $network.Options.'com.docker.network.bridge.gateway_mode_ipv4' -ne 'isolated'
  ) { Stop-R6 'network properties changed after service startup.' }
  $attached = @($network.Containers.PSObject.Properties.Value | ForEach-Object { $_.Name } | Sort-Object)
  $expected = @($ExpectedContainerIds | Sort-Object)
  if (Compare-Object -ReferenceObject $expected -DifferenceObject $attached) { Stop-R6 'network has an unexpected attached container.' }
}

function Invoke-PsqlPeer([string]$PgId, [string]$Database, [string]$Sql) {
  $arguments = @('exec', '-i', '--user', 'postgres', $PgId, 'psql', '-X', '-U', 'postgres', '-d', $Database, '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|')
  $label = 'peer psql on new synthetic database ' + $Database
  $inputText = $Sql + [Environment]::NewLine
  return Invoke-Docker -Arguments $arguments -Label $label -InputText $inputText
}

function New-RandomSecret {
  $bytes = [byte[]]::new(36)
  [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  return [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Invoke-DockerContainerInput([string[]]$Arguments, [string]$InputText, [string]$Label, [int]$TimeoutSeconds = 900) {
  $result = Invoke-Process $DockerExe (@('--context', $DockerContext) + $Arguments) $InputText $TimeoutSeconds
  $combined = $result.StdOut + "`n" + $result.StdErr
  $sha = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($combined)))
  return [PSCustomObject]@{ ExitCode = $result.ExitCode; StdOut = $result.StdOut; OutputSha256 = $sha; Label = $Label }
}

function Wait-Postgres([string]$ContainerId) {
  for ($attempt = 0; $attempt -lt 45; $attempt++) {
    try {
      $null = Invoke-Docker @('exec', $ContainerId, 'pg_isready', '-q', '-U', 'postgres', '-d', 'postgres') 'PostgreSQL readiness probe' 20
      return
    } catch {
      Start-Sleep -Seconds 2
    }
  }
  Stop-R6 'fresh PostgreSQL did not become ready within the bounded probe window.'
}

function Wait-Redis([string]$ContainerId) {
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    try {
      $pong = Invoke-Docker @('exec', $ContainerId, 'redis-cli', '--raw', 'PING') 'dedicated Redis readiness probe' 15
      if ($pong -eq 'PONG') { return }
    } catch { }
    Start-Sleep -Seconds 1
  }
  Stop-R6 'dedicated Redis did not become ready within the bounded probe window.'
}

function Invoke-Build {
  $script:FailureStage = 'review'
  if (-not $Gate7Reviewed -or -not $BuildAuthorized) { Stop-R6 'build requires Gate7 review and explicit -BuildAuthorized.' }
  Assert-ReviewManifest
  $script:FailureStage = 'runid'
  if (-not $RunId -or $RunId -notmatch '^[a-f0-9]{10}$') { Stop-R6 'build requires a fresh ten-hex RunId.' }
  $script:FailureStage = 'candidate'
  if (-not $Backend -or -not (Test-Path -LiteralPath $Backend -PathType Container)) { Stop-R6 'candidate backend directory is missing.' }
  $script:FailureStage = 'docker_context'
  Assert-DockerContext
  $script:FailureStage = 'candidate'
  Assert-Candidate
  $script:FailureStage = 'capacity'
  Assert-Resources 'build'
  $script:FailureStage = 'image'
  $null = Assert-LocalImage $NodeBase 'Node base'
  $script:FailureStage = 'context_creation'
  $context = Join-Path $ArtifactRoot "r6-container-context-$RunId"
  $tag = "op41-auth-r6-runner:$RunId"
  $manifestPath = Join-Path $ArtifactRoot "r6-container-build-$RunId.json"
  if (Test-Path -LiteralPath $manifestPath) { Stop-R6 'build manifest exists; preserving it.' }
  New-BuildContext $context
  $script:FailureStage = 'docker_build'
  $buildOutput = Invoke-Docker @(
    'build', '--pull=false', '--platform=linux/amd64', '--resource=memory=3g', '--resource=cpu-quota=200000', '--resource=cpu-period=100000', '--network=default', '--no-cache',
    "--build-arg=OP41_SOURCE_SHA=$ExpectedSourceSha", "--build-arg=OP41_LOCK_SHA256=$ExpectedLockSha",
    "--tag=$tag", "--file=$Dockerfile", $context
  ) 'isolated runner image build' $null 1800
  $script:FailureStage = 'identity'
  $imageId = Invoke-Docker @('image', 'inspect', '--format={{.Id}}', $tag) 'built image identity check'
  if ($imageId -notmatch '^sha256:[0-9a-f]{64}$') { Stop-R6 'built image did not return a full immutable image ID.' }
  $manifest = [ordered]@{
    mode = 'build-only'
    runId = $RunId
    imageId = $imageId
    tag = $tag
    buildxVersion = $BuildxVersion
    baseImage = $NodeBase
    sourceSha = $ExpectedSourceSha
    lockSha256 = $ExpectedLockSha
    buildOutputSha256 = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($buildOutput)))
    builtAtUtc = [DateTime]::UtcNow.ToString('o')
  }
  [IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 6) + "`n")
  Write-Output "Built immutable runner image $imageId; manifest $manifestPath"
}

function Invoke-Run {
  $script:RuntimeEvidenceHashes = @{}
  $script:FailureStage = 'review'
  if (-not $Gate7Reviewed -or -not $Execute) { Stop-R6 'run requires Gate7 review and explicit -Execute.' }
  Assert-ReviewManifest
  $script:FailureStage = 'runid'
  if (-not $RunId -or $RunId -notmatch '^[a-f0-9]{10}$') { Stop-R6 'run requires the exact ten-hex RunId used for the approved image build.' }
  $script:FailureStage = 'candidate'
  if (-not $Backend -or -not (Test-Path -LiteralPath $Backend -PathType Container)) { Stop-R6 'candidate backend directory is missing.' }
  $script:FailureStage = 'docker_context'
  Assert-DockerContext
  $script:FailureStage = 'candidate'
  Assert-Candidate
  $script:FailureStage = 'capacity'
  Assert-Resources 'run'
  $script:FailureStage = 'image'
  $PostgresImageId = Assert-LocalImage $PostgresImage 'PostgreSQL 17.9'
  $RedisImageId = Assert-LocalImage $RedisImage 'Redis r6'
  $script:FailureStage = 'build_manifest'
  $buildManifestPath = Join-Path $ArtifactRoot "r6-container-build-$RunId.json"
  if (-not (Test-Path -LiteralPath $buildManifestPath -PathType Leaf)) { Stop-R6 'no reviewed build manifest exists for this RunId.' }
  $buildManifest = Get-Content -LiteralPath $buildManifestPath -Raw | ConvertFrom-Json
  if ($buildManifest.sourceSha -ne $ExpectedSourceSha -or $buildManifest.lockSha256 -ne $ExpectedLockSha -or $buildManifest.baseImage -ne $NodeBase) {
    Stop-R6 'build manifest does not match the frozen source/lock/base image.'
  }
  $runnerImageId = [string]$buildManifest.imageId
  if ($runnerImageId -notmatch '^sha256:[0-9a-f]{64}$') { Stop-R6 'runner image manifest lacks a full image ID.' }
  $script:FailureStage = 'runner_identity'
  $runnerImageIdCheck = Invoke-Docker @('image', 'inspect', '--format={{.Id}}', $runnerImageId) 'runner image identity check'
  $runnerImageLabels = Invoke-Docker @('image', 'inspect', '--format={{json .Config.Labels}}', $runnerImageId) 'runner image label check' | ConvertFrom-Json
  if ($runnerImageIdCheck -ne $runnerImageId -or
      $runnerImageLabels.'org.opencontainers.image.revision' -ne $ExpectedSourceSha -or
      $runnerImageLabels.'io.pubsystem.op41.lock-sha256' -ne $ExpectedLockSha) {
    Stop-R6 'runner image labels do not match the candidate provenance.'
  }

  $script:FailureStage = 'network_name_list'
  $networkName = Get-RunName 'net'
  $pgName = Get-RunName 'pg'
  $redisName = Get-RunName 'redis'
  $migrationName = Get-RunName 'migration'
  $appName = Get-RunName 'app'
  Assert-NamesUnused -NetworkName $networkName -ContainerNames @($pgName, $redisName, $migrationName, $appName)
  $subnet = Select-NonOverlappingSubnet
  $script:FailureStage = 'address_plan'
  $pgIp = Get-AddressInSubnet $subnet 2
  $redisIp = Get-AddressInSubnet $subnet 3
  $migrationIp = Get-AddressInSubnet $subnet 4
  $appIp = Get-AddressInSubnet $subnet 5
  $dbName = "op41_auth_r6_${RunId}_test"
  $migrationUser = "op41_mig_$RunId"
  $script:FailureStage = 'random_material'
  $runtimeUser = "op41_rt_$RunId"
  $migrationPassword = New-RandomSecret
  $runtimePassword = New-RandomSecret
  $postgresAdminPassword = New-RandomSecret
  $syntheticPassword = New-RandomSecret
  $networkId = $null
  $pgId = $null
  $redisId = $null
  $migrationId = $null
  $appId = $null
  $fixtureManifest = $null
  $status = 'started'
  $stageHashes = $script:RuntimeEvidenceHashes
  $script:FailureStage = 'evidence_directory'
  $evidenceDirectory = Join-Path $ArtifactRoot "evidence-r6-container-$RunId"
  if (Test-Path -LiteralPath $evidenceDirectory) { Stop-R6 'evidence directory already exists; preserving it.' }
  New-Item -ItemType Directory -Path $evidenceDirectory | Out-Null

  try {
    $script:FailureStage = 'network_create'
    $networkId = Invoke-Docker @('network', 'create', '--driver=bridge', '--internal', '--ipv6=false', '--opt', 'com.docker.network.bridge.gateway_mode_ipv4=isolated', "--subnet=$subnet", $networkName) 'internal network creation'
    if ($networkId -notmatch '^[0-9a-f]{64}$') { Stop-R6 'internal network did not return a full ID.' }
    $Created.network = $networkId
    $net = @((Invoke-Docker @('network', 'inspect', $networkId) 'internal network verification' | ConvertFrom-Json))[0]
    $gatewayMode = $net.Options.PSObject.Properties['com.docker.network.bridge.gateway_mode_ipv4'].Value
    if (-not $net.Internal -or $net.EnableIPv6 -or $gatewayMode -ne 'isolated' -or $net.IPAM.Config[0].Subnet -ne $subnet -or $net.Containers.Count -ne 0) {
      Stop-R6 'created network is not IPv4-isolated, IPv6-disabled, or the expected empty subnet.'
    }

    $script:FailureStage = 'postgres_start'
    $pgCreateArguments = @(
      'run', '--pull=never', '--detach', "--name=$pgName", "--network=$networkName", "--ip=$pgIp",
      '--cpus=1.5', '--memory=2g', '--pids-limit=256',
      '--tmpfs=/var/lib/postgresql/data:rw,nosuid,nodev,size=1536m', '--tmpfs=/var/run/postgresql:rw,nosuid,nodev,size=16m',
      '--env=POSTGRES_USER=postgres', '--env=POSTGRES_DB=postgres', '--env=POSTGRES_HOST_AUTH_METHOD=scram-sha-256',
      '--env=POSTGRES_INITDB_ARGS=--auth-local=peer --auth-host=scram-sha-256',
      '--env=POSTGRES_PASSWORD', $PostgresImageId
    )
    try {
      $pgId = Invoke-Docker -Arguments $pgCreateArguments -Label 'fresh PostgreSQL 17.9 container creation' -ProcessEnvironment @{ POSTGRES_PASSWORD = $postgresAdminPassword }
    } finally {
      $postgresAdminPassword = $null
    }
    if ($pgId -notmatch '^[0-9a-f]{64}$') { Stop-R6 'PostgreSQL container did not return a full ID.' }
    $Created.pg = $pgId
    $script:FailureStage = 'postgres_ready'
    Assert-Container $pgId $networkName $pgIp ([uint64]2GB) ([uint64]1500000000)
    Wait-Postgres $pgId

    $script:FailureStage = 'redis_start'
    $redisId = Invoke-Docker @(
      'run', '--pull=never', '--detach', "--name=$redisName", "--network=$networkName", "--ip=$redisIp",
      '--cpus=0.5', '--memory=128m', '--pids-limit=128', '--read-only', '--tmpfs=/data:rw,noexec,nosuid,nodev,size=32m',
      $RedisImageId, 'redis-server', '--save', '', '--appendonly', 'no'
    ) 'dedicated Redis r6 container creation'
    if ($redisId -notmatch '^[0-9a-f]{64}$') { Stop-R6 'Redis container did not return a full ID.' }
    $Created.redis = $redisId
    $script:FailureStage = 'redis_ready'
    Assert-Container $redisId $networkName $redisIp ([uint64]128MB) ([uint64]500000000)
    Wait-Redis $redisId

    $script:FailureStage = 'role_setup'
    $sqlStatements = @(
      "CREATE ROLE `"$migrationUser`" LOGIN PASSWORD '$migrationPassword' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;"
      "CREATE ROLE `"$runtimeUser`" LOGIN PASSWORD '$runtimePassword' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;"
      "CREATE DATABASE `"$dbName`" OWNER `"$migrationUser`";"
      "REVOKE TEMP ON DATABASE `"$dbName`" FROM PUBLIC;"
      "SELECT rolname || '|' || rolsuper || '|' || rolcreatedb || '|' || rolcreaterole || '|' || rolbypassrls || '|' || rolinherit || '|' || rolcanlogin FROM pg_roles WHERE rolname IN ('$migrationUser', '$runtimeUser') ORDER BY rolname;"
    )
    $sql = [string]::Join([Environment]::NewLine, [string[]]$sqlStatements)
    $roleSummary = Invoke-PsqlPeer $pgId 'postgres' $sql
    $expectedRoles = @("$migrationUser|false|false|false|false|false|true", "$runtimeUser|false|false|false|false|false|true")
    if (@($roleSummary.Split([Environment]::NewLine, [StringSplitOptions]::RemoveEmptyEntries)) -notcontains $expectedRoles[0] -or
        @($roleSummary.Split([Environment]::NewLine, [StringSplitOptions]::RemoveEmptyEntries)) -notcontains $expectedRoles[1]) {
      Stop-R6 'peer-created migration/runtime roles failed the NOSUPERUSER/NOBYPASSRLS check.'
    }
    $connectGrant = "GRANT CONNECT ON DATABASE `"$dbName`" TO `"$runtimeUser`";"
    $null = Invoke-PsqlPeer $pgId 'postgres' $connectGrant

    $migrationTargetJson = ConvertTo-Json -InputObject @(@{ host = $pgIp; port = 5432 }) -Compress
    $nodeBaseEnv = @(
      '--env=NODE_OPTIONS=--require=/opt/op41/r6-container-egress-guard.cjs',
      '--env=OP41_R6_INTERNAL_NETWORK=1',
      '--env=OP41_R6_INTERNAL_ROLE=migration',
      "--env=OP41_R6_INTERNAL_TARGETS=$migrationTargetJson",
      '--env=OP41_R6_LOOPBACK_PORTS='
    )
    $migrationInput = [ordered]@{
      database = $dbName; pgHost = $pgIp; pgPort = 5432
      migrationUser = $migrationUser; migrationPassword = $migrationPassword
      syntheticPassword = $syntheticPassword
    } | ConvertTo-Json -Compress
    $script:FailureStage = 'migration_seed'
    $migrationArgs = @(
      'run', '--pull=never', '--interactive', "--name=$migrationName", "--network=$networkName", "--ip=$migrationIp",
      '--cpus=1.5', '--memory=2g', '--pids-limit=256', '--read-only', '--tmpfs=/tmp:rw,noexec,nosuid,size=256m'
    ) + $nodeBaseEnv + @('--entrypoint=node', $runnerImageId, '/opt/op41/r6-container-runner.mjs', 'migrate-seed')
    $migrationResult = Invoke-DockerContainerInput $migrationArgs ($migrationInput + "`n") 'separate migration/fixture container' 900
    $stageHashes['migrationOutput'] = $migrationResult.OutputSha256
    $migrationId = (Invoke-Docker @('ps', '-aq', '--filter', "name=^/$migrationName$") 'migration container identity lookup').Trim()
    if ($migrationId -notmatch '^[0-9a-f]{64}$') { Stop-R6 'migration container identity could not be pinned.' }
    $Created.migration = $migrationId
    Assert-Container $migrationId $networkName $migrationIp ([uint64]2GB) ([uint64]1500000000)
    Assert-NoPostgresAdminCredential $migrationId
    if ($migrationResult.ExitCode -ne 0) { Stop-R6 "migration container failed; output sha256=$($migrationResult.OutputSha256)." }
    $migrationOutput = $migrationResult.StdOut
    $fixtureLine = @($migrationOutput -split "`r?`n" | Where-Object { $_.StartsWith('R6_FIXTURE_MANIFEST_B64:') } | Select-Object -Last 1)
    if ($fixtureLine.Count -ne 1) { Stop-R6 'migration container did not return the expected fixture manifest.' }
    $fixtureB64 = $fixtureLine[0].Substring('R6_FIXTURE_MANIFEST_B64:'.Length)
    $fixtureJson = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($fixtureB64))
    $fixtureManifest = $fixtureJson | ConvertFrom-Json

    $script:FailureStage = 'runtime_grants'
    $grantStatements = @(
      "REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM `"$runtimeUser`";"
      "REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM `"$runtimeUser`";"
      "REVOKE CREATE, TEMP ON DATABASE `"$dbName`" FROM `"$runtimeUser`";"
      "REVOKE CREATE ON SCHEMA public FROM `"$runtimeUser`";"
      "GRANT USAGE ON SCHEMA public TO `"$runtimeUser`";"
      "GRANT SELECT ON TABLE public.tenants TO `"$runtimeUser`";"
      "GRANT SELECT ON TABLE public.funcionarios TO `"$runtimeUser`";"
      'GRANT UPDATE (status, terminal_online, ultimo_login_at, ultimo_terminal) ON TABLE public.funcionarios TO "' + $runtimeUser + '";'
      "GRANT SELECT, INSERT ON TABLE public.refresh_tokens TO `"$runtimeUser`";"
      'GRANT UPDATE (revoked, "revokedAt", "revokedByIp", "replacedByToken") ON TABLE public.refresh_tokens TO "' + $runtimeUser + '";'
      "GRANT INSERT ON TABLE public.audit_logs TO `"$runtimeUser`";"
      @"
WITH expected(table_name, privilege_type) AS (VALUES
  ('tenants', 'SELECT'),
  ('funcionarios', 'SELECT'),
  ('refresh_tokens', 'SELECT'), ('refresh_tokens', 'INSERT'),
  ('audit_logs', 'INSERT')
), expected_columns(table_name, column_name, privilege_type) AS (VALUES
  ('funcionarios', 'status', 'UPDATE'),
  ('funcionarios', 'terminal_online', 'UPDATE'),
  ('funcionarios', 'ultimo_login_at', 'UPDATE'),
  ('funcionarios', 'ultimo_terminal', 'UPDATE'),
  ('refresh_tokens', 'revoked', 'UPDATE'),
  ('refresh_tokens', 'revokedAt', 'UPDATE'),
  ('refresh_tokens', 'revokedByIp', 'UPDATE'),
  ('refresh_tokens', 'replacedByToken', 'UPDATE')
), table_privileges(privilege_type) AS (VALUES
  ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')
), actual AS (
  SELECT c.relname AS table_name, p.privilege_type
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN table_privileges p
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND has_table_privilege('$runtimeUser', c.oid, p.privilege_type)
), actual_columns AS (
  SELECT c.relname AS table_name, a.attname AS column_name, 'UPDATE' AS privilege_type
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    AND has_column_privilege('$runtimeUser', c.oid, a.attnum, 'UPDATE')
)
SELECT has_database_privilege('$runtimeUser', current_database(), 'CONNECT')
  AND NOT has_database_privilege('$runtimeUser', current_database(), 'CREATE')
  AND NOT has_database_privilege('$runtimeUser', current_database(), 'TEMP')
  AND has_schema_privilege('$runtimeUser', 'public', 'USAGE')
  AND NOT has_schema_privilege('$runtimeUser', 'public', 'CREATE')
  AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = (SELECT oid FROM pg_roles WHERE rolname = '$runtimeUser'))
  AND NOT EXISTS (SELECT 1 FROM (SELECT * FROM actual EXCEPT SELECT * FROM expected) extra)
  AND NOT EXISTS (SELECT 1 FROM (SELECT * FROM expected EXCEPT SELECT * FROM actual) missing)
  AND NOT EXISTS (SELECT 1 FROM (SELECT * FROM actual_columns EXCEPT SELECT * FROM expected_columns) extra_column)
  AND NOT EXISTS (SELECT 1 FROM (SELECT * FROM expected_columns EXCEPT SELECT * FROM actual_columns) missing_column)
  AND NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'S'
      AND (has_sequence_privilege('$runtimeUser', c.oid, 'USAGE')
        OR has_sequence_privilege('$runtimeUser', c.oid, 'SELECT')
        OR has_sequence_privilege('$runtimeUser', c.oid, 'UPDATE'))
  );
"@
    )
    $grantSql = [string]::Join([Environment]::NewLine, [string[]]$grantStatements)
    $grantSummary = Invoke-PsqlPeer $pgId $dbName $grantSql
    if ($grantSummary -notmatch '(?m)^t$|(?m)^true$') { Stop-R6 'runtime role privilege matrix contains missing or excessive grants.' }

    $script:FailureStage = 'app_module'
    $jestTargetJson = ConvertTo-Json -InputObject @(@{ host = $pgIp; port = 5432 }, @{ host = $redisIp; port = 6379 }) -Compress
    $jestEnv = @(
      '--env=NODE_OPTIONS=--require=/opt/op41/r6-container-egress-guard.cjs',
      '--env=OP41_R6_INTERNAL_NETWORK=1',
      '--env=OP41_R6_INTERNAL_ROLE=jest',
      "--env=OP41_R6_INTERNAL_TARGETS=$jestTargetJson",
      '--env=OP41_R6_LOOPBACK_PORTS=16379,39001'
    )
    $jestInput = [ordered]@{
      database = $dbName; pgHost = $pgIp; pgPort = 5432
      runtimeUser = $runtimeUser; runtimePassword = $runtimePassword
      redisHost = $redisIp; redisPort = 6379; fixtures = $fixtureManifest
    } | ConvertTo-Json -Depth 8 -Compress
    $appArgs = @(
      'run', '--pull=never', '--interactive', "--name=$appName", "--network=$networkName", "--ip=$appIp",
      '--cpus=2', '--memory=3g', '--pids-limit=512', '--read-only', '--tmpfs=/tmp:rw,noexec,nosuid,size=256m'
    ) + $jestEnv + @('--entrypoint=node', $runnerImageId, '/opt/op41/r6-container-runner.mjs', 'jest')
    $appResult = Invoke-DockerContainerInput $appArgs ($jestInput + "`n") 'AppModule/Jest runtime container' 1200
    $stageHashes['appOutput'] = $appResult.OutputSha256
    $appId = (Invoke-Docker @('ps', '-aq', '--filter', "name=^/$appName$") 'AppModule container identity lookup').Trim()
    if ($appId -notmatch '^[0-9a-f]{64}$') { Stop-R6 'AppModule container identity could not be pinned.' }
    $Created.app = $appId
    Assert-Container $appId $networkName $appIp ([uint64]3GB) ([uint64]2000000000)
    Assert-NoPostgresAdminCredential $appId
    if ($appResult.ExitCode -ne 0) { Stop-R6 "AppModule/Jest container failed; output sha256=$($appResult.OutputSha256)." }
    if ($appResult.StdOut -notmatch '(?m)^R6_RUNTIME_ROLE_PREFLIGHT:PASS$') { Stop-R6 'runtime role identity/password separation preflight marker was absent.' }
    $appOutput = $appResult.StdOut
    $script:FailureStage = 'network_membership'
    Assert-NetworkMembership $networkId $networkName @($pgId, $redisId, $migrationId, $appId) $subnet
    $status = 'completed'
    $script:FailureStage = 'evidence_copy'
    $evidencePath = Join-Path $evidenceDirectory 'auth-http-sid-lookup'
    $null = New-Item -ItemType Directory -Path $evidencePath
    $null = Invoke-Docker @('cp', "$appId`:/tmp/op41-auth-evidence/.", $evidencePath) 'sanitized lookup evidence copy'
    $stageHashes['migrationOutput'] = $migrationResult.OutputSha256
    $stageHashes['appOutput'] = $appResult.OutputSha256
  }
  finally {
    $handoff = [ordered]@{
      status = $status
      runId = $RunId
      candidateSha = $ExpectedSourceSha
      lockSha256 = $ExpectedLockSha
      subnet = $subnet
      networkName = $networkName
      networkId = $networkId
      pgContainerName = $pgName
      pgContainerId = $pgId
      redisContainerName = $redisName
      redisContainerId = $redisId
      migrationContainerName = $migrationName
      migrationContainerId = $migrationId
      appContainerName = $appName
      appContainerId = $appId
      stageOutputSha256 = $stageHashes
      resourcePolicy = 'internal-only, no ports, no bind mounts, no Docker socket, no cleanup'
    }
    [IO.File]::WriteAllText((Join-Path $evidenceDirectory 'HANDOFF.json'), ($handoff | ConvertTo-Json -Depth 8) + "`n")
  }
  Write-Output "R6 synthetic run completed; sanitized evidence preserved at $evidenceDirectory"
}

try {
  foreach ($name in $DockerEnvironmentNames) {
    $SavedDockerEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    [Environment]::SetEnvironmentVariable($name, $null, 'Process')
  }
  if ($Mode -eq 'selftest') {
    if ($SimulateRuntimeFailureStage) {
      if ($SimulateRuntimeFailureStage -notin $RuntimeFailureStages) { Stop-R6 'internal diagnostic simulation stage is not allowlisted.' }
      $script:FailureStage = $SimulateRuntimeFailureStage
      Stop-R6 'internal sanitized runtime diagnostic simulation.'
    }
    $categoryCases = @(
      @{ Text = 'unauthorized: authentication required'; Expected = 'registry_auth' },
      @{ Text = 'no space left on device'; Expected = 'disk' },
      @{ Text = 'process killed due to out of memory'; Expected = 'memory' },
      @{ Text = 'network is unreachable'; Expected = 'network' },
      @{ Text = 'apk add failed'; Expected = 'apk_install' },
      @{ Text = 'npm ERR! install failed'; Expected = 'npm_install' },
      @{ Text = 'failed to compute cache key'; Expected = 'dockerfile_or_context' },
      @{ Text = 'opaque build failure'; Expected = 'unclassified' }
    )
    foreach ($case in $categoryCases) {
      if ((Get-SafeBuildFailureCategory $case.Text) -ne $case.Expected) { Stop-R6 'safe build failure category selftest failed.' }
    }
    $runtimeBlocked = $false
    try { Assert-RuntimeReviewScope ([PSCustomObject]@{ runtimeApproved = $false; approvalScope = 'BUILD_ONLY_PULL_FALSE' }) } catch { $runtimeBlocked = $_.Exception.Message -like '*explicit runtimeApproved=true*' }
    if (-not $runtimeBlocked) { Stop-R6 'runtime approval guard negative selftest failed.' }
    Assert-RuntimeReviewScope ([PSCustomObject]@{ runtimeApproved = $true; approvalScope = 'RUNTIME_R6' })
    & $NodeExe $Selftest
    if ($LASTEXITCODE -ne 0) { Stop-R6 'pure local selftest failed.' }
  } elseif ($Mode -eq 'build') {
    Invoke-Build
  } elseif ($Mode -eq 'preflight') {
    Invoke-NetworkPreflight
  } else {
    Invoke-Run
  }
} catch {
  $buildFailureStages = @('review', 'runid', 'candidate', 'docker_context', 'capacity', 'image', 'context_creation', 'docker_build', 'identity')
  $runtimeDiagnosticSimulation = $Mode -eq 'selftest' -and $SimulateRuntimeFailureStage -eq $FailureStage
  if (($Mode -in @('run', 'preflight') -or $runtimeDiagnosticSimulation) -and $FailureStage -in $RuntimeFailureStages) {
    $diagnosticSuffix = [Guid]::NewGuid().ToString('N')
    $diagnosticPath = Join-Path $ArtifactRoot "r6-runtime-diagnostic-$diagnosticSuffix.json"
    $runtimeCategory = if ($FailureStage -in @('review', 'runid', 'candidate', 'docker_context', 'capacity', 'image', 'build_manifest', 'runner_identity', 'network_name_list', 'container_name_check', 'docker_network_list', 'docker_network_inspect', 'host_route_inventory', 'subnet_selection', 'address_plan', 'random_material', 'evidence_directory')) { 'preflight' }
      elseif ($FailureStage -in @('network_create', 'postgres_start', 'postgres_ready', 'redis_start', 'redis_ready')) { 'ephemeral_infrastructure' }
      elseif ($FailureStage -in @('role_setup', 'migration_seed', 'runtime_grants', 'app_module')) { 'auth_runtime' }
      else { 'evidence' }
    $preflightResult = if ($runtimeCategory -eq 'preflight') { 'FAILED' } else { 'PASSED' }
    $evidenceHashes = [ordered]@{}
    foreach ($evidenceName in @('migrationOutput', 'appOutput')) {
      if ($RuntimeEvidenceHashes.ContainsKey($evidenceName) -and $RuntimeEvidenceHashes[$evidenceName] -match '^[A-F0-9]{64}$') {
        $evidenceHashes[$evidenceName] = $RuntimeEvidenceHashes[$evidenceName]
      }
    }
    $diagnostic = [ordered]@{
      mode = $Mode; stage = $FailureStage; category = $runtimeCategory; exitCode = 1
      candidateSha = $ExpectedSourceSha; lockSha256 = $ExpectedLockSha
      preflightResult = $preflightResult; evidenceSha256 = $evidenceHashes
      recordedAtUtc = [DateTime]::UtcNow.ToString('o')
    }
    try { [IO.File]::WriteAllText($diagnosticPath, ($diagnostic | ConvertTo-Json -Depth 4) + "`n") } catch { }
    [Console]::Error.WriteLine("OP41 R6 run failed stage=$FailureStage exit_code=1")
  } elseif ($Mode -eq 'build' -and $FailureStage -in $buildFailureStages) {
    $diagnosticSuffix = [Guid]::NewGuid().ToString('N')
    $diagnosticPath = Join-Path $ArtifactRoot "r6-build-diagnostic-$diagnosticSuffix.json"
    $diagnostic = [ordered]@{ mode = 'build'; stage = $FailureStage; exitCode = 1; recordedAtUtc = [DateTime]::UtcNow.ToString('o') }
    if ($FailureStage -eq 'docker_build' -and $BuildFailureCategory -in @('network', 'registry_auth', 'disk', 'memory', 'npm_install', 'apk_install', 'dockerfile_or_context', 'unclassified') -and $BuildFailureOutputSha256 -match '^[A-F0-9]{64}$') {
      $diagnostic.buildFailureCategory = $BuildFailureCategory
      $diagnostic.buildOutputSha256 = $BuildFailureOutputSha256
    }
    try { [IO.File]::WriteAllText($diagnosticPath, ($diagnostic | ConvertTo-Json -Depth 4) + "`n") } catch { }
    [Console]::Error.WriteLine("OP41 R6 build failed stage=$FailureStage exit_code=1")
  } else {
    [Console]::Error.WriteLine('OP41 r6 coordinator refused or stopped; no raw process output or credentials are shown.')
  }
  exit 1
} finally {
  foreach ($name in $DockerEnvironmentNames) {
    [Environment]::SetEnvironmentVariable($name, $SavedDockerEnvironment[$name], 'Process')
  }
}

