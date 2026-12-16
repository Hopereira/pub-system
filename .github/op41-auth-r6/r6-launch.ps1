param(
  [ValidateSet('selftest', 'dry-run', 'execute')]
  [string]$Mode = 'dry-run',
  [switch]$Gate7Reviewed
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$runner = Join-Path $PSScriptRoot 'r6-runner.mjs'
$guard = Join-Path $PSScriptRoot 'r6-egress-guard.cjs'
$guardSelftest = Join-Path $PSScriptRoot 'r6-egress-guard-selftest.cjs'
$sensitiveName = '^(NODE_OPTIONS|NODE_PATH|OP41_R6_LOOPBACK_PORTS|OP41_R6_INTERNAL_NETWORK|OP41_R6_INTERNAL_TARGETS|DATABASE_URL|DB_|POSTGRES_|PG[A-Z0-9_]*|ALERT|SMTP|EMAIL|SENTRY|WEBHOOK|MERCADOPAGO|MP_|PICPAY|PAGSEGURO|PAYMENT|GCS|CLOUD|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|npm_config_(proxy|https_proxy))'
$savedEnvironment = @{}
$exitCode = 1

function Get-FreeLoopbackPort([int[]]$Excluded) {
  for ($attempt = 0; $attempt -lt 32; $attempt++) {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Parse('127.0.0.1'), 0)
    try {
      $listener.Start()
      $port = [int]$listener.LocalEndpoint.Port
    }
    finally {
      $listener.Stop()
    }
    if ($port -gt 0 -and $Excluded -notcontains $port) { return $port }
  }
  throw 'Unable to select distinct loopback ports for the isolated r6 run.'
}

try {
  foreach ($entry in Get-ChildItem Env:) {
    if ($entry.Name -match $sensitiveName) {
      $savedEnvironment[$entry.Name] = $entry.Value
      Remove-Item -LiteralPath "Env:$($entry.Name)" -ErrorAction SilentlyContinue
    }
  }

  $node = (Get-Command node.exe -ErrorAction Stop).Source
  if (-not (Test-Path -LiteralPath $runner -PathType Leaf) -or -not (Test-Path -LiteralPath $guard -PathType Leaf)) {
    throw 'The frozen r6 runner or egress guard is missing.'
  }

  if ($Mode -eq 'execute') {
    if (-not $Gate7Reviewed) { throw 'Execution requires the reviewed Gate7 handoff flag.' }
    $redisPort = Get-FreeLoopbackPort -Excluded @(55491)
    $relayPort = Get-FreeLoopbackPort -Excluded @(55491, $redisPort)
    $apiPort = Get-FreeLoopbackPort -Excluded @(55491, $redisPort, $relayPort)
    $guardPath = $guard.Replace('\', '/')
    if ($guardPath -match '\s') { throw 'Guard path contains whitespace; refusing ambiguous NODE_OPTIONS parsing.' }
    $env:NODE_OPTIONS = "--require=$guardPath"
    $env:OP41_R6_LOOPBACK_PORTS = "55491,$redisPort,$relayPort,$apiPort"
    $nodeArgs = @(
      $runner, '--execute', '--gate7-reviewed',
      '--redis-host-port', "$redisPort", '--relay-port', "$relayPort", '--api-port', "$apiPort"
    )
    & $node @nodeArgs
    $exitCode = $LASTEXITCODE
  }
  elseif ($Mode -eq 'selftest') {
    & $node $guardSelftest
    if ($LASTEXITCODE -ne 0) { throw 'The egress guard selftest failed.' }
    & $node $runner '--selftest'
    $exitCode = $LASTEXITCODE
  }
  else {
    & $node $runner '--dry-run'
    $exitCode = $LASTEXITCODE
  }
}
catch {
  [Console]::Error.WriteLine('OP41 r6 launcher refused to continue; inspect the local script status without exposing environment values.')
  $exitCode = 1
}
finally {
  foreach ($entry in Get-ChildItem Env:) {
    if ($entry.Name -match $sensitiveName) {
      Remove-Item -LiteralPath "Env:$($entry.Name)" -ErrorAction SilentlyContinue
    }
  }
  foreach ($name in $savedEnvironment.Keys) {
    Set-Item -LiteralPath "Env:$name" -Value $savedEnvironment[$name]
  }
}

exit $exitCode
