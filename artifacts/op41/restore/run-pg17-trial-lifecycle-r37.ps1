[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$RepoRoot,
  [Parameter(Mandatory = $true)][string]$SharedModules
)
$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $RepoRoot).Path)
$candidate = Join-Path $repoRoot '.worktrees\op41-trial-diagnostic-6cb'
$expectedHead = '6cb587d5bff28ac7707cd90905ad8892d23573aa'
$backend = Join-Path $candidate 'backend'
$sharedModules = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $SharedModules).Path)
$container = 'pubsystem-op41-trial-pg17-6cb587d5-r37'
$database = 'op41_trial_diagnostic_test'
$hostAddress = '127.0.0.1'
$hostPort = 55748
$image = 'postgres:17'
$appRole = 'op41_restore_app'
$migrationRole = 'op41_restore_migrator'
$testRole = 'op41_restore_test_runner'
$runRestorePostgresSuite = $true
$runSubscriptionRlsContextSuite = $true
$runBillingCancelPostgresSuite = $false
$artifactDirectory = Join-Path $repoRoot 'artifacts\op41\restore'
$logPath = Join-Path $artifactDirectory 'pg17-trial-lifecycle-6cb587d5-r37.log'
$jestConfigPath = Join-Path $artifactDirectory 'jest-trial-lifecycle-6cb587d5-r37-pg17.json'
$secretDirectory = Join-Path $env:TEMP ('op41-restore-' + [Guid]::NewGuid().ToString('N'))
$secretFile = Join-Path $secretDirectory 'postgres-password'
$containerCreated = $false
$script:roleSqlStage = 'UNCLASSIFIED'

function Assert-CandidateFrozen {
  $safeCandidate = $candidate.Replace('\','/')
  $headOutput = git -c "safe.directory=$safeCandidate" -C $candidate rev-parse HEAD
  if ($LASTEXITCODE -ne 0 -or -not $headOutput) { throw 'Candidate HEAD unavailable; refusing test.' }
  $head = ($headOutput | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $head -ne $expectedHead) { throw 'Candidate HEAD changed; refusing test.' }
  $status = git -c "safe.directory=$safeCandidate" -C $candidate status --porcelain
  $allowedDiagnosticDiff = @(' M backend/test/integration/trial-expiration-transition.postgres.spec.ts',' M backend/test/integration/trial-lifecycle-orchestrator.postgres.spec.ts')
  $expectedStatus = ($allowedDiagnosticDiff | Sort-Object) -join '|'
  $statusLines = @($status | ForEach-Object { [string]$_ } | Sort-Object)
  if ($LASTEXITCODE -ne 0 -or $statusLines.Count -ne 2 -or ($statusLines -join '|') -ne $expectedStatus) { throw 'Diagnostic worktree contains an unexpected change; refusing test.' }
}
function Write-Log([string]$Line) { [IO.File]::AppendAllText($logPath, $Line + [Environment]::NewLine, [Text.UTF8Encoding]::new($false)) }
function Get-SafeAssertionSummary([string]$Failure) {
  $allowedNames = 'scannedCount|expiredToFreeCount|failedCount|skippedCount|updatedCount|alreadyClean|candidateCount|state|status|decision'
  $safeValuePattern = '^(?:[0-9]{1,6}|ACTIVE|CANCELLED|TRIAL|ATIVO|INATIVO|FREE|BASIC|PRO|uncertain|confirmed|PENDING|COMPLETED|EXPIRE_TO_FREE|SKIP|FAILED|undefined|null)$'
  $expectedMatch = [regex]::Match($Failure, '(?is)Expected:(?<expected>.*?)(?=\r?\n\s*Received:)')
  $receivedMatch = [regex]::Match($Failure, '(?is)Received:(?<received>.*?)(?=\r?\n\s*(?:Stack Trace:|at\s)|$)')
  if ($expectedMatch.Success -and $receivedMatch.Success) {
    $parts = [Collections.Generic.List[string]]::new()
    $sections = @(
      [pscustomobject]@{ Label='EXPECTED'; Text=$expectedMatch.Groups['expected'].Value },
      [pscustomobject]@{ Label='RECEIVED'; Text=$receivedMatch.Groups['received'].Value }
    )
    foreach ($side in $sections) {
      foreach ($match in [regex]::Matches($side.Text, "(?i)\b(?<key>$allowedNames)\b\W*(?<value>[A-Za-z0-9_-]{1,32})")) {
        $value = $match.Groups['value'].Value
        if ($value -match $safeValuePattern) { $parts.Add("$($side.Label)_$($match.Groups['key'].Value)=$value") }
      }
    }
    if ($parts.Count -gt 0) { return ($parts | Select-Object -Unique | Select-Object -First 10) -join ',' }
    if ($Failure -match '(?is)Expected:\W*(?<expected>[A-Za-z0-9_-]{1,32}).{0,240}?Received:\W*(?<received>[A-Za-z0-9_-]{1,32})') {
      $expected = $Matches.expected; $received = $Matches.received
      if ($expected -match $safeValuePattern -and $received -match $safeValuePattern) { return "expected=$expected,received=$received" }
    }
  }
  return 'NONE'
}
function Invoke-AdminSql([string]$Sql) {
  $Sql | docker exec -i $container psql -U postgres -d $database -X -qAt -v ON_ERROR_STOP=1 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Synthetic role/schema SQL failed; output suppressed.' }
}
function Invoke-RoleSql([string]$Role, [string]$Sql) {
  $result = $Sql | docker exec -i $container psql -U $Role -d $database -X -qAt -v ON_ERROR_STOP=1 --set=VERBOSITY=verbose 2>&1
  $sqlExit = $LASTEXITCODE
  if ($sqlExit -ne 0) {
    $safeSqlState = 'UNKNOWN'
    $errorText = ($result | Out-String)
    if ($errorText -match '(?i)SQLSTATE\s*[:=]?\s*([0-9A-Z]{5})') { $safeSqlState = $Matches[1] }
    elseif ($errorText -match '(?i)ERROR:\s*([0-9A-Z]{5})') { $safeSqlState = $Matches[1] }
    elseif ($errorText -match '(?i)ERROR:\s*\[[^]]*\]\s*([0-9A-Z]{5})') { $safeSqlState = $Matches[1] }
    $safeSubstage = $script:roleSqlStage
    $stageMatches = [regex]::Matches($errorText, 'ROLE_STAGE=([A-Z0-9_]{1,64})')
    if ($stageMatches.Count) { $safeSubstage = $stageMatches[$stageMatches.Count - 1].Groups[1].Value }
    $safeSqlClass = switch ($safeSqlState) { '42501' { 'INSUFFICIENT_PRIVILEGE_OR_RLS' } '23503' { 'FOREIGN_KEY' } '23505' { 'UNIQUE_CONSTRAINT' } '23502' { 'NOT_NULL' } default { 'OTHER' } }
    $safeObject = 'NONE'
    if ($errorText -match '(?i)row-level security policy for table "([a-zA-Z0-9_]{1,63})"') { $safeSqlClass = 'RLS_POLICY'; $safeObject = $Matches[1] }
    elseif ($errorText -match '(?i)permission denied for table "?([a-zA-Z0-9_]{1,63})"?') { $safeSqlClass = 'TABLE_PERMISSION'; $safeObject = $Matches[1] }
    elseif ($errorText -match '(?i)violates foreign key constraint "([a-zA-Z0-9_]{1,63})"') { $safeSqlClass = 'FOREIGN_KEY'; $safeObject = $Matches[1] }
    Write-Log "ROLE_SQL_FAILURE;STAGE=$safeSubstage;SQLSTATE=$safeSqlState;CLASS=$safeSqlClass;OBJECT=$safeObject"
    throw "Role-scoped assertion failed at $safeSubstage; SQLSTATE=$safeSqlState; class=$safeSqlClass; object=$safeObject; output suppressed."
  }
  return ($result -join "`n").Trim()
}
function Invoke-Node([string]$NodePath, [string]$WorkingDirectory, [string[]]$ChildArguments, [hashtable]$ChildEnvironment) {
  $psi = [Diagnostics.ProcessStartInfo]::new()
  $psi.FileName = $NodePath; $psi.WorkingDirectory = $WorkingDirectory
  $psi.UseShellExecute = $false; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
  foreach ($argument in $ChildArguments) { [void]$psi.ArgumentList.Add($argument) }
  $psi.Environment.Clear()
  foreach ($key in $ChildEnvironment.Keys) { $psi.Environment[$key] = [string]$ChildEnvironment[$key] }
  $process = [Diagnostics.Process]::new(); $process.StartInfo = $psi
  [void]$process.Start(); $stdout = $process.StandardOutput.ReadToEndAsync(); $stderr = $process.StandardError.ReadToEndAsync()
  $process.WaitForExit(); $outText = $stdout.GetAwaiter().GetResult(); $errText = $stderr.GetAwaiter().GetResult()
  $cleanOut = [regex]::Replace($outText, '\x1b\[[0-?]*[ -/]*[@-~]', '')
  $cleanErr = [regex]::Replace($errText, '\x1b\[[0-?]*[ -/]*[@-~]', '')
  $outLines = @($cleanOut -split "`r?`n" | ForEach-Object { $_.TrimStart() })
  $safeLines = @($outLines | Where-Object { $_ -match '^(PASS |FAIL |Test Suites:|Tests:|Snapshots:|Time:|Ran all test suites|● |No tests found|error TS\d{4})' } | Select-Object -First 50)
  $safeDiagnosticLines = @($outLines | ForEach-Object { [regex]::Match($_,'SAFE_TRIAL_(?:FAILURE|LIFECYCLE_COUNTS);[A-Za-z0-9_=;,-]+').Value } | Where-Object { $_ } | Select-Object -First 30)
  $safeDiagnosticLines += @($cleanErr -split "`r?`n" | ForEach-Object { [regex]::Match($_,'SAFE_TRIAL_(?:FAILURE|LIFECYCLE_COUNTS);[A-Za-z0-9_=;,-]+').Value } | Where-Object { $_ } | Select-Object -First 30)
  $safeErrors = @()
  $combinedOutput = "$cleanOut`n$cleanErr"
  $failureClass = 'NONE'
  if ($combinedOutput -match '(?i)\b(?<class>QueryFailedError|TSError|TypeError|ReferenceError|SyntaxError|RangeError|ConflictException|Error)\b') { $failureClass = $Matches.class }
  $failureKind = 'UNCLASSIFIED'
  if ($combinedOutput -match '(?i)Cannot find module') { $failureKind = 'MODULE_RESOLUTION' }
  elseif ($combinedOutput -match '(?i)error\s+TS\d{4}|TSError') { $failureKind = 'TYPESCRIPT_COMPILE' }
  elseif ($combinedOutput -match '(?i)unexpected token|failed to parse') { $failureKind = 'PARSE_ERROR' }
  elseif ($combinedOutput -match '(?i)test suite failed to run|failed before running') { $failureKind = 'SUITE_LOAD' }
  $failureTsCode = 'NONE'; if ($combinedOutput -match '(?i)\b(TS\d{4})\b') { $failureTsCode = $Matches[1] }
  $failureFrames = @([regex]::Matches($combinedOutput, '(?<file>[A-Za-z0-9_.-]+\.ts):(?<line>\d+):\d+') | ForEach-Object { "$($_.Groups['file'].Value):$($_.Groups['line'].Value)" } | Select-Object -Unique -First 8)
  $failureTests = @($outLines | Where-Object { $_ -match '^● ' } | ForEach-Object { $_ -replace '[^A-Za-z0-9_ ●:>./-]','?' } | Select-Object -First 8)
  Write-Log "JEST_EXIT=$($process.ExitCode);SAFE_SUMMARY_LINES=$($safeLines.Count);SAFE_ERROR_LINES=$($safeErrors.Count)"
  $safeSqlState = 'NONE'; if ($combinedOutput -match '(?i)(?:SQLSTATE|driverError\.code|code)\W*([0-9A-Z]{5})') { $safeSqlState = $Matches[1] }
  $safeRelation = 'NONE'; if ($combinedOutput -match '(?i)(?:permission denied for table|row-level security policy for table|relation|table)\W+"?([a-zA-Z0-9_]{1,63})') { $safeRelation = $Matches[1] }
  $safeConstraint = 'NONE'; if ($combinedOutput -match '(?i)(?:constraint|constraint_name)\W+"?([a-zA-Z0-9_]{1,63})') { $safeConstraint = $Matches[1] }
  if ($process.ExitCode -ne 0) { Write-Log "JEST_FAILURE_CLASS=$failureClass;KIND=$failureKind;TSCODE=$failureTsCode;SQLSTATE=$safeSqlState;RELATION=$safeRelation;CONSTRAINT=$safeConstraint;FRAMES=$($failureFrames -join ',');TESTS=$($failureTests -join ' || ')" }
  if ($process.ExitCode -ne 0 -and $failureClass -eq 'TSError') {
    $tsDiagnostic = [regex]::Match($combinedOutput, '(?im)(?<file>[A-Za-z0-9_-]+\.ts)\((?<line>\d+),(?<column>\d+)\):\s*error\s+(?<code>TS\d{4})')
    if ($tsDiagnostic.Success) { Write-Log "TSC_FAILURE;FILE=$($tsDiagnostic.Groups['file'].Value);LINE=$($tsDiagnostic.Groups['line'].Value);CODE=$($tsDiagnostic.Groups['code'].Value)" } else { Write-Log 'TSC_FAILURE;FILE=NONE;LINE=NONE;CODE=NONE' }
  }
  foreach ($line in @($safeLines + $safeDiagnosticLines + $safeErrors)) { Write-Log ('JEST_SAFE=' + ($line -replace '[\r\n]',' ')) }
  $outText = $null; $errText = $null
  return @{ ExitCode = $process.ExitCode; Summary = $safeLines }
}
function Set-SecretAcl([string]$Path, [bool]$Directory) {
  $acl = Get-Acl -LiteralPath $Path; $acl.SetAccessRuleProtection($true, $false)
  foreach ($rule in @($acl.Access)) { [void]$acl.RemoveAccessRuleAll($rule) }
  $inheritance = if ($Directory) { [System.Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit' } else { [System.Security.AccessControl.InheritanceFlags]::None }
  $propagation = [System.Security.AccessControl.PropagationFlags]::None
  foreach ($identity in @([System.Security.Principal.WindowsIdentity]::GetCurrent().Name, 'NT AUTHORITY\SYSTEM')) {
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($identity,'FullControl',$inheritance,$propagation,'Allow')
    [void]$acl.AddAccessRule($rule)
  }
  Set-Acl -LiteralPath $Path -AclObject $acl
}

Assert-CandidateFrozen
if (@(Get-NetTCPConnection -LocalPort $hostPort -State Listen -ErrorAction SilentlyContinue).Count) { throw 'Loopback test port is occupied.' }
if (@(docker ps -a --filter "name=^/$container$" --format '{{.Names}}').Count) { throw 'Exact container name exists; refusing reuse.' }
if (-not (Test-Path -LiteralPath (Join-Path $sharedModules 'jest\bin\jest.js')) -or -not (Test-Path -LiteralPath (Join-Path $sharedModules 'ts-node\dist\bin.js'))) { throw 'Approved shared node modules unavailable.' }
$imageId = (docker image inspect $image --format '{{.Id}}').Trim()
if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL 17 image unavailable.' }
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$adminPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$migrationPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$appPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$testPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$null = New-Item -ItemType Directory -Path $secretDirectory -Force
Set-SecretAcl $secretDirectory $true
[IO.File]::WriteAllText($secretFile,$adminPassword,[Text.UTF8Encoding]::new($false)); Set-SecretAcl $secretFile $false

try {
  $dockerArgs = @('run','-d','--name',$container,'--publish',"${hostAddress}:${hostPort}:5432",'--mount',"type=bind,source=$secretFile,target=/run/secrets/pgpass,readonly",'--tmpfs','/var/lib/postgresql/data:rw,size=1024m','--tmpfs','/var/run/postgresql:rw,size=16m','-e','POSTGRES_USER=postgres','-e','POSTGRES_PASSWORD_FILE=/run/secrets/pgpass','-e',"POSTGRES_DB=$database",'-e','PGDATA=/var/lib/postgresql/data/pgdata',$image)
  $null = docker @dockerArgs
  if ($LASTEXITCODE -ne 0) { throw 'New isolated PostgreSQL container failed to start.' }
  $containerCreated = $true
  $inspect = (docker inspect $container | ConvertFrom-Json)[0]
  if (@($inspect.Mounts | Where-Object Type -eq 'volume').Count -or -not $inspect.HostConfig.Tmpfs.PSObject.Properties['/var/lib/postgresql/data'] -or @($inspect.NetworkSettings.Ports.'5432/tcp' | Where-Object { $_.HostIp -eq $hostAddress -and $_.HostPort -eq [string]$hostPort }).Count -ne 1) { throw 'Container is not loopback-only, tmpfs, and volume-free.' }
  $ready = $false
  for ($i=0; $i -lt 60; $i++) { docker exec $container pg_isready -U postgres -d $database 2>$null | Out-Null; if ($LASTEXITCODE -eq 0) {$ready=$true;break}; Start-Sleep -Seconds 2 }
  if (-not $ready) { throw 'PostgreSQL readiness timed out.' }
  Remove-Item -LiteralPath $secretFile -Force

  Invoke-AdminSql "CREATE ROLE $migrationRole LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$migrationPassword'; CREATE ROLE $appRole LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$appPassword'; CREATE ROLE $testRole LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$testPassword'; ALTER DATABASE $database OWNER TO $migrationRole; GRANT CONNECT ON DATABASE $database TO $appRole,$testRole; GRANT CREATE,USAGE ON SCHEMA public TO $migrationRole;"
  $common = @{ PATH = "$(Split-Path $nodePath -Parent);$env:SystemRoot\System32"; SystemRoot=$env:SystemRoot; WINDIR=$env:WINDIR; TEMP=$env:TEMP; TMP=$env:TEMP; NODE_ENV='test'; NODE_PATH=$sharedModules; DB_HOST=$hostAddress; DB_PORT=[string]$hostPort; DB_DATABASE=$database; DB_SSL='false'; DATABASE_URL='' }
  $migrateEnv = $common.Clone(); $migrateEnv.DB_USER=$migrationRole; $migrateEnv.DB_PASSWORD=$migrationPassword; $migrateEnv.DB_BOOTSTRAP_CONFIRM="${hostAddress}:${hostPort}/${database}"; $migrateEnv.TENANT_RECOVERY_APP_ROLE=$appRole
  $migrationResult = Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'ts-node/dist/bin.js'),'--project',(Join-Path $backend 'tsconfig.json'),(Join-Path $backend 'src/run-migrations.ts')) $migrateEnv
  if ($migrationResult.ExitCode -ne 0) { throw 'Canonical migrations failed under explicit migrator role; child output suppressed.' }
  Invoke-AdminSql "GRANT USAGE ON SCHEMA public TO $testRole; GRANT CREATE ON SCHEMA public TO $testRole; GRANT SELECT,INSERT,UPDATE,DELETE ON public.tenants,public.plans,public.subscriptions,public.tenant_timeline_events TO $testRole; GRANT SELECT ON public.tenant_recovery_maintenance TO $testRole; ALTER TABLE public.tenants OWNER TO $testRole; ALTER TABLE public.tenant_timeline_events OWNER TO $testRole;"
  Write-Log "TRIAL_DIAGNOSTIC_ROLES=app,migrator,test_runner:NOBYPASSRLS;TEST_ROLE=fixture_observer;TEST_TABLE_OWNERS=tenants,tenant_timeline_events"
  $testEnv=$common.Clone(); $testEnv.DB_USER=$testRole; $testEnv.DB_PASSWORD=$testPassword
  $trialJsonPath = Join-Path $secretDirectory 'trial-jest.json'
  $trialResult=Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',(Join-Path $backend 'test/jest-integration.json'),'--runInBand','--no-cache','--json','--outputFile',$trialJsonPath,'--verbose','--runTestsByPath',(Join-Path $backend 'test/integration/trial-lifecycle-orchestrator.postgres.spec.ts')) $testEnv
  Write-Log "TRIAL_DIAGNOSTIC_JEST_EXIT=$($trialResult.ExitCode)"
  if (Test-Path -LiteralPath $trialJsonPath) {
    $report = Get-Content -LiteralPath $trialJsonPath -Raw | ConvertFrom-Json
    foreach ($suite in @($report.testResults)) {
      $specName = [IO.Path]::GetFileName([string]$suite.name)
      $assertionTotal = @($suite.assertionResults).Count
      $suiteText = ([string]$suite.message + "`n" + [string]$suite.failureMessage)
      $suiteErrorClass = 'NONE'; if ($suiteText -match '(?m)^\s*(?<class>[A-Za-z_$][A-Za-z0-9_$.]{0,79}(?:Error|Exception))\s*:') { $suiteErrorClass = $Matches.class }
      $suiteSqlState = 'NONE'; if ($suiteText -match '(?i)(?:SQLSTATE|driverError\.code|code)\W*([0-9A-Z]{5})') { $suiteSqlState = $Matches[1] }
      $suiteTable = 'NONE'; if ($suiteText -match '(?i)(?:permission denied for table|row-level security policy for table|relation|table)\W+"?([A-Za-z0-9_]{1,63})') { $suiteTable = $Matches[1] }
      $suiteConstraint = 'NONE'; if ($suiteText -match '(?i)(?:constraint|constraint_name)\W+"?([A-Za-z0-9_]{1,63})') { $suiteConstraint = $Matches[1] }
      $suiteCauseCode = 'NONE'; if ($suiteText -match '(?i)(?:cause\.code|CAUSE_CODE)\W*[:=]?\W*([A-Z0-9_]{1,64})') { $suiteCauseCode = $Matches[1] }
      $suiteAppCode = 'NONE'; if ($suiteText -match '(?i)(?:APP_CODE|response\.code)\W*[:=]?\W*([A-Z0-9_]{1,64})') { $suiteAppCode = $Matches[1] }
      $suiteFrame = 'NONE'; if ($suiteText -match '(?<file>[A-Za-z0-9_.-]+\.ts):(?<line>\d+):\d+') { $suiteFrame = "$($Matches.file):$($Matches.line)" }
      Write-Log "TRIAL_DIAGNOSTIC_SUITE;SPEC=$specName;STATUS=$($suite.status);ASSERTIONS=$assertionTotal;CLASS=$suiteErrorClass;SQLSTATE=$suiteSqlState;TABLE=$suiteTable;CONSTRAINT=$suiteConstraint;CAUSE_CODE=$suiteCauseCode;APP_CODE=$suiteAppCode;FRAME=$suiteFrame"
      foreach ($assertion in @($suite.assertionResults)) {
        $fullName = ([string]$assertion.fullName -replace '[^A-Za-z0-9_ >./-]','?')
        if ($fullName.Length -gt 180) { $fullName = $fullName.Substring(0,180) }
        Write-Log "TRIAL_DIAGNOSTIC_CASE;SPEC=$specName;STATUS=$($assertion.status);FULL_NAME=$fullName"
        if ($assertion.status -eq 'failed') {
          $failure = [string]::Join("`n", @($assertion.failureMessages))
          $errorClass='NONE'; if($failure -match '(?<class>[A-Za-z_$][A-Za-z0-9_$.]{0,79}(?:Error|Exception))'){$errorClass=$Matches.class}
          $sqlState='NONE'; if($failure -match '(?i)(?:SQLSTATE|driverError\.code|code)\W*([0-9A-Z]{5})'){$sqlState=$Matches[1]}
          $table='NONE'; if($failure -match '(?i)(?:permission denied for table|row-level security policy for table|relation|table)\W+"?([A-Za-z0-9_]{1,63})'){$table=$Matches[1]}
          $constraint='NONE'; if($failure -match '(?i)(?:constraint|constraint_name)\W+"?([A-Za-z0-9_]{1,63})'){$constraint=$Matches[1]}
          $appCode='NONE'; if($failure -match '(?i)(?:APP_CODE|response\.code|code)\W*[:=]?\W*([A-Z][A-Z0-9_]{1,63})'){$appCode=$Matches[1]}
          $frame='NONE'; if($failure -match '(?<file>(?:trial-expiration-transition|trial-lifecycle-orchestrator)\.postgres\.spec\.ts):(?<line>\d+)'){$frame="$($Matches.file):$($Matches.line)"}
          Write-Log "TRIAL_DIAGNOSTIC_FAILURE;SPEC=$specName;FULL_NAME=$fullName;CLASS=$errorClass;SQLSTATE=$sqlState;TABLE=$table;CONSTRAINT=$constraint;APP_CODE=$appCode;FRAME=$frame"
        }
      }
      foreach ($consoleEntry in @($suite.console)) {
        foreach ($diagnostic in [regex]::Matches([string]$consoleEntry.message,'SAFE_TRIAL_FAILURE;[A-Za-z0-9_=;,-]+')) { Write-Log ('TRIAL_DIAGNOSTIC_SAFE=' + $diagnostic.Value) }
      }
    }
  } else { Write-Log 'TRIAL_DIAGNOSTIC_JSON=NOT_CREATED' }
  Invoke-AdminSql "ALTER TABLE public.tenants OWNER TO $migrationRole; ALTER TABLE public.tenant_timeline_events OWNER TO $migrationRole;"
  Write-Log 'TRIAL_DIAGNOSTIC_TABLE_OWNERS_RESTORED=true'
  Remove-Item -LiteralPath $trialJsonPath -Force -ErrorAction SilentlyContinue
  if($trialResult.ExitCode -ne 0){throw "Targeted Trial PostgreSQL diagnostics failed with exit $($trialResult.ExitCode); safe test metadata recorded."}
  Write-Log "TRIAL_DIAGNOSTIC_PASS;HEAD=$expectedHead;CONTAINER=$container;PORT=${hostAddress}:$hostPort;SPECS=1;ROLES=NOBYPASSRLS;CONTAINER_REMOVED=false"
  return
  $tableList='public.tenants,public.plans,public.payment_configs,public.tenant_timeline_events,public.empresas,public.ambientes,public.paginas_evento,public.medalhas,public.clientes,public.funcionarios,public.mesas,public.produtos,public.pontos_entrega,public.eventos,public.turnos_funcionario,public.aberturas_caixa,public.comandas,public.movimentacoes_caixa,public.sangrias,public.fechamentos_caixa,public.medalhas_garcons,public.avaliacoes,public.comanda_agregados,public.pedidos,public.itens_pedido,public.retiradas_itens,public.tenant_lifecycle_notification_recipients,public.subscriptions,public.payment_transactions,public.support_tickets,public.support_attachments,public.tenant_recovery_points,public.tenant_recovery_maintenance,public.tenant_recovery_packages,public.audit_logs,public.migrations,public.incidents,public.incident_events,public.incident_affected_tenants,public.client_error_reports,public.super_admin_notifications'
  Invoke-AdminSql "GRANT USAGE ON SCHEMA public TO $appRole,$testRole; GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE $tableList TO $testRole; GRANT USAGE,SELECT,UPDATE ON SEQUENCE public.migrations_id_seq TO $testRole; ALTER TABLE public.audit_logs OWNER TO $testRole;"
  Invoke-AdminSql "GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.tenants TO $migrationRole; GRANT UPDATE ON TABLE public.tenants TO $migrationRole WITH GRANT OPTION;"
  Invoke-AdminSql "GRANT SELECT ON public.retiradas_itens,public.medalhas_garcons,public.itens_pedido,public.pedidos,public.comandas,public.produtos,public.funcionarios,public.ambientes,public.medalhas TO $testRole;"
  Invoke-AdminSql "GRANT SELECT ON public.tenants,public.payment_configs,public.plans TO $appRole,$testRole; GRANT SELECT,INSERT,UPDATE ON public.subscriptions,public.payment_transactions TO $appRole; GRANT SELECT ON public.subscriptions,public.payment_transactions,public.migrations TO $testRole;"
  Invoke-AdminSql "GRANT CREATE ON SCHEMA public TO $testRole; GRANT TRIGGER ON public.incident_affected_tenants,public.client_error_reports,public.tenants TO $testRole; ALTER TABLE public.incident_affected_tenants OWNER TO $testRole; ALTER TABLE public.client_error_reports OWNER TO $testRole; ALTER TABLE public.tenants OWNER TO $testRole; ALTER TABLE public.tenant_timeline_events OWNER TO $testRole; GRANT SELECT,INSERT,UPDATE,DELETE ON public.tenant_timeline_events,public.support_attachments,public.support_ticket_comments,public.support_ticket_events,public.refresh_tokens,public.password_resets TO $testRole;"
  $flags=(docker exec $container psql -U postgres -d $database -X -qAt -c "SELECT count(*) FILTER (WHERE NOT rolsuper AND NOT rolbypassrls)||'|'||count(*) FILTER (WHERE rolsuper OR rolbypassrls) FROM pg_roles WHERE rolname IN ('$appRole','$migrationRole','$testRole')" 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $flags -ne '3|0') { throw 'Role flag assertion failed.' }
  $rls=(docker exec $container psql -U postgres -d $database -X -qAt -c "SELECT count(*) FROM pg_class WHERE oid IN ('public.tenant_recovery_maintenance'::regclass,'public.tenant_recovery_points'::regclass,'public.medalhas'::regclass,'public.medalhas_garcons'::regclass,'public.retiradas_itens'::regclass) AND relrowsecurity AND relforcerowsecurity" 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $rls -ne '5') { throw 'FORCE RLS catalog assertion failed for recovery, medal, and withdrawal tables.' }
  Write-Log 'TEMP_TRIGGER_OWNER=tenant_timeline_events->testRole;FORCE_RLS_TABLES=5/5;testRole=NOBYPASSRLS'
  $timelinePrivileges = Invoke-RoleSql $testRole "SELECT current_user||'|'||has_table_privilege(current_user,'public.tenant_timeline_events','SELECT')::text||'|'||has_table_privilege(current_user,'public.tenant_timeline_events','INSERT')::text||'|'||has_table_privilege(current_user,'public.tenant_timeline_events','UPDATE')::text||'|'||has_table_privilege(current_user,'public.tenant_timeline_events','DELETE')::text;"
  Write-Log "TEST_ROLE_TIMELINE_PRIVILEGES=$timelinePrivileges;ROLE=NOBYPASSRLS"

  $tenantA=[Guid]::NewGuid().ToString(); $tenantB=[Guid]::NewGuid().ToString(); $pointA=[Guid]::NewGuid().ToString(); $pointB=[Guid]::NewGuid().ToString()
  Invoke-RoleSql $migrationRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantA'; INSERT INTO tenant_recovery_points(id,tenant_id,operation_id,state,object_prefix,manifest_sha256,schema_version,registry_version) VALUES('$pointA','$tenantA','00000000-0000-4000-8000-000000000001','READY','tenant-recovery/rls-test/a/','$(('a'*64))','rls-test','1'); SET LOCAL app.current_tenant_id='$tenantB'; INSERT INTO tenant_recovery_points(id,tenant_id,operation_id,state,object_prefix,manifest_sha256,schema_version,registry_version) VALUES('$pointB','$tenantB','00000000-0000-4000-8000-000000000002','READY','tenant-recovery/rls-test/b/','$(('b'*64))','rls-test','1'); COMMIT;" | Out-Null
  if ((Invoke-RoleSql $appRole 'SELECT count(*) FROM tenant_recovery_points') -ne '0') { throw 'Contextless app role exposed rows.' }
  if ((Invoke-RoleSql $appRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantA'; SELECT count(*) FROM tenant_recovery_points WHERE tenant_id IN ('$tenantA','$tenantB'); ROLLBACK;") -ne '1') { throw 'Tenant A FORCE RLS assertion failed.' }
  if ((Invoke-RoleSql $appRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantB'; SELECT count(*) FROM tenant_recovery_points WHERE tenant_id IN ('$tenantA','$tenantB'); ROLLBACK;") -ne '1') { throw 'Tenant B FORCE RLS assertion failed.' }
  if ((Invoke-RoleSql $appRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantA'; WITH updated AS (UPDATE tenant_recovery_points SET state='FAILED' WHERE tenant_id='$tenantB' RETURNING 1) SELECT count(*) FROM updated; ROLLBACK;") -ne '0') { throw 'Cross-tenant update succeeded.' }
  Invoke-RoleSql $migrationRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantA'; DELETE FROM tenant_recovery_points WHERE tenant_id='$tenantA'; SET LOCAL app.current_tenant_id='$tenantB'; DELETE FROM tenant_recovery_points WHERE tenant_id='$tenantB'; COMMIT;" | Out-Null
  Write-Log 'APP_ROLE_RLS_RUNTIME=A/B/contextless/cross-update=PASS;roles=NOBYPASSRLS'

  $medalA=[Guid]::NewGuid().ToString(); $medalB=[Guid]::NewGuid().ToString(); $employeeA=[Guid]::NewGuid().ToString(); $employeeB=[Guid]::NewGuid().ToString()
  $environmentA=[Guid]::NewGuid().ToString(); $environmentB=[Guid]::NewGuid().ToString(); $comandaA=[Guid]::NewGuid().ToString(); $comandaB=[Guid]::NewGuid().ToString()
  $pedidoA=[Guid]::NewGuid().ToString(); $pedidoB=[Guid]::NewGuid().ToString(); $productA=[Guid]::NewGuid().ToString(); $productB=[Guid]::NewGuid().ToString()
  $itemA=[Guid]::NewGuid().ToString(); $itemB=[Guid]::NewGuid().ToString(); $awardA=[Guid]::NewGuid().ToString(); $awardB=[Guid]::NewGuid().ToString()
  $retiradaA=[Guid]::NewGuid().ToString(); $retiradaB=[Guid]::NewGuid().ToString()
  $script:roleSqlStage = 'MEDAL_RETIRADA_SEED_TENANT_A_B'
  Invoke-RoleSql $testRole @"
BEGIN;
SET LOCAL app.current_tenant_id='$tenantA';
\echo ROLE_STAGE=TENANT_A
INSERT INTO public.tenants(id,nome,slug,status,plano) VALUES('$tenantA','RLS A','op41-rls-a-$($tenantA.Substring(0,8))','ATIVO','FREE');
\echo ROLE_STAGE=ENVIRONMENT_A
INSERT INTO public.ambientes(id,tenant_id,nome) VALUES('$environmentA','$tenantA','RLS A');
\echo ROLE_STAGE=EMPLOYEE_A
INSERT INTO public.funcionarios(id,tenant_id,nome,email,senha) VALUES('$employeeA','$tenantA','RLS A','a-$($tenantA.Substring(0,8))@test.invalid','synthetic');
\echo ROLE_STAGE=MEDAL_A
INSERT INTO public.medalhas(id,tenant_id,tipo,nome,descricao,icone,nivel,requisitos,ativo) VALUES('$medalA','$tenantA','ROOKIE','RLS A','seed A','star','bronze','{}'::jsonb,true);
\echo ROLE_STAGE=AWARD_A
INSERT INTO public.medalhas_garcons(id,tenant_id,funcionario_id,medalha_id) VALUES('$awardA','$tenantA','$employeeA','$medalA');
\echo ROLE_STAGE=COMANDA_A
INSERT INTO public.comandas(id,tenant_id) VALUES('$comandaA','$tenantA');
\echo ROLE_STAGE=PEDIDO_A
INSERT INTO public.pedidos(id,tenant_id,"comandaId") VALUES('$pedidoA','$tenantA','$comandaA');
\echo ROLE_STAGE=PRODUCT_A
INSERT INTO public.produtos(id,tenant_id,nome,preco,categoria) VALUES('$productA','$tenantA','RLS A',1,'synthetic');
\echo ROLE_STAGE=ITEM_A
INSERT INTO public.itens_pedido(id,tenant_id,"pedidoId","produtoId","precoUnitario") VALUES('$itemA','$tenantA','$pedidoA','$productA',1);
\echo ROLE_STAGE=RETIRADA_A
INSERT INTO public.retiradas_itens(id,tenant_id,item_pedido_id,garcom_id,ambiente_id) VALUES('$retiradaA','$tenantA','$itemA','$employeeA','$environmentA');
SET LOCAL app.current_tenant_id='$tenantB';
\echo ROLE_STAGE=TENANT_B
INSERT INTO public.tenants(id,nome,slug,status,plano) VALUES('$tenantB','RLS B','op41-rls-b-$($tenantB.Substring(0,8))','ATIVO','FREE');
\echo ROLE_STAGE=ENVIRONMENT_B
INSERT INTO public.ambientes(id,tenant_id,nome) VALUES('$environmentB','$tenantB','RLS B');
\echo ROLE_STAGE=EMPLOYEE_B
INSERT INTO public.funcionarios(id,tenant_id,nome,email,senha) VALUES('$employeeB','$tenantB','RLS B','b-$($tenantB.Substring(0,8))@test.invalid','synthetic');
\echo ROLE_STAGE=MEDAL_B
INSERT INTO public.medalhas(id,tenant_id,tipo,nome,descricao,icone,nivel,requisitos,ativo) VALUES('$medalB','$tenantB','ROOKIE','RLS B','seed B','star','bronze','{}'::jsonb,true);
\echo ROLE_STAGE=AWARD_B
INSERT INTO public.medalhas_garcons(id,tenant_id,funcionario_id,medalha_id) VALUES('$awardB','$tenantB','$employeeB','$medalB');
\echo ROLE_STAGE=COMANDA_B
INSERT INTO public.comandas(id,tenant_id) VALUES('$comandaB','$tenantB');
\echo ROLE_STAGE=PEDIDO_B
INSERT INTO public.pedidos(id,tenant_id,"comandaId") VALUES('$pedidoB','$tenantB','$comandaB');
\echo ROLE_STAGE=PRODUCT_B
INSERT INTO public.produtos(id,tenant_id,nome,preco,categoria) VALUES('$productB','$tenantB','RLS B',1,'synthetic');
\echo ROLE_STAGE=ITEM_B
INSERT INTO public.itens_pedido(id,tenant_id,"pedidoId","produtoId","precoUnitario") VALUES('$itemB','$tenantB','$pedidoB','$productB',1);
\echo ROLE_STAGE=RETIRADA_B
INSERT INTO public.retiradas_itens(id,tenant_id,item_pedido_id,garcom_id,ambiente_id) VALUES('$retiradaB','$tenantB','$itemB','$employeeB','$environmentB');
COMMIT;
"@ | Out-Null
  $script:roleSqlStage = 'MEDAL_RETIRADA_CONTEXTLESS_READ'
  $contextlessRls = Invoke-RoleSql $appRole 'SELECT (SELECT count(*) FROM public.medalhas)::text||(SELECT count(*) FROM public.medalhas_garcons)::text||(SELECT count(*) FROM public.retiradas_itens)::text;'
  if ($contextlessRls -ne '000') { throw 'App role saw medal or withdrawal rows without tenant context.' }
  $script:roleSqlStage = 'MEDAL_RETIRADA_READ_TENANT_A'
  $visibleA = Invoke-RoleSql $appRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantA'; SELECT (SELECT count(*) FROM public.medalhas WHERE id IN ('$medalA','$medalB'))::text||'|'||(SELECT count(*) FROM public.medalhas_garcons WHERE id IN ('$awardA','$awardB'))::text||'|'||(SELECT count(*) FROM public.retiradas_itens WHERE id IN ('$retiradaA','$retiradaB'))::text; ROLLBACK;"
  if ($visibleA -ne '1|1|1') { throw 'App role did not see exactly tenant A rows in medal/withdrawal tables.' }
  $script:roleSqlStage = 'MEDAL_RETIRADA_READ_TENANT_B'
  $visibleB = Invoke-RoleSql $appRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantB'; SELECT (SELECT count(*) FROM public.medalhas WHERE id IN ('$medalA','$medalB'))::text||'|'||(SELECT count(*) FROM public.medalhas_garcons WHERE id IN ('$awardA','$awardB'))::text||'|'||(SELECT count(*) FROM public.retiradas_itens WHERE id IN ('$retiradaA','$retiradaB'))::text; ROLLBACK;"
  if ($visibleB -ne '1|1|1') { throw 'App role did not see exactly tenant B rows in medal/withdrawal tables.' }
  $script:roleSqlStage = 'MEDAL_RETIRADA_CROSS_TENANT_UPDATE'
  $crossUpdateA = Invoke-RoleSql $appRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantA'; WITH changed AS (UPDATE public.medalhas SET descricao='cross' WHERE id='$medalB' RETURNING id) SELECT count(*) FROM changed; ROLLBACK;"
  $crossUpdateAward = Invoke-RoleSql $appRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantA'; WITH changed AS (UPDATE public.medalhas_garcons SET metadata='{}'::jsonb WHERE id='$awardB' RETURNING id) SELECT count(*) FROM changed; ROLLBACK;"
  $crossUpdateRetirada = Invoke-RoleSql $appRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantA'; WITH changed AS (UPDATE public.retiradas_itens SET observacao='cross' WHERE id='$retiradaB' RETURNING id) SELECT count(*) FROM changed; ROLLBACK;"
  if ($crossUpdateA -ne '0' -or $crossUpdateAward -ne '0' -or $crossUpdateRetirada -ne '0') { throw 'Cross-tenant UPDATE was not filtered by FORCE RLS.' }
  $appMedal=[Guid]::NewGuid().ToString(); $appAward=[Guid]::NewGuid().ToString(); $appRetirada=[Guid]::NewGuid().ToString()
  $script:roleSqlStage = 'MEDAL_RETIRADA_APP_TENANT_A_CRUD'
  Invoke-RoleSql $appRole @"
BEGIN;
SET LOCAL app.current_tenant_id='$tenantA';
INSERT INTO public.medalhas(id,tenant_id,tipo,nome,descricao,icone,nivel,requisitos,ativo) VALUES('$appMedal','$tenantA','ROOKIE','App write','A write','star','bronze','{}'::jsonb,true);
UPDATE public.medalhas SET descricao='A update' WHERE id='$appMedal';
INSERT INTO public.medalhas_garcons(id,tenant_id,funcionario_id,medalha_id) VALUES('$appAward','$tenantA','$employeeA','$medalA');
UPDATE public.medalhas_garcons SET metadata='{"proof":"A"}'::jsonb WHERE id='$appAward';
INSERT INTO public.retiradas_itens(id,tenant_id,item_pedido_id,garcom_id,ambiente_id) VALUES('$appRetirada','$tenantA','$itemA','$employeeA','$environmentA');
UPDATE public.retiradas_itens SET observacao='A update' WHERE id='$appRetirada';
DO `$`$ BEGIN
  IF (SELECT count(*) FROM public.medalhas WHERE id='$appMedal') <> 1
    OR (SELECT count(*) FROM public.medalhas_garcons WHERE id='$appAward') <> 1
    OR (SELECT count(*) FROM public.retiradas_itens WHERE id='$appRetirada') <> 1 THEN
    RAISE EXCEPTION 'Tenant A CRUD insert/update failed';
  END IF;
END `$`$;
DELETE FROM public.retiradas_itens WHERE id='$appRetirada';
DELETE FROM public.medalhas_garcons WHERE id='$appAward';
DELETE FROM public.medalhas WHERE id='$appMedal';
COMMIT;
"@ | Out-Null
  $crossInsert = @"
DO `$`$ BEGIN
  PERFORM set_config('app.current_tenant_id','$tenantA',true);
  BEGIN
    INSERT INTO public.medalhas(id,tenant_id,tipo,nome,descricao,icone,nivel,requisitos,ativo) VALUES('$( [Guid]::NewGuid().ToString() )','$tenantB','ROOKIE','cross','cross','star','bronze','{}'::jsonb,true);
    RAISE EXCEPTION 'cross-tenant insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.medalhas_garcons(id,tenant_id,funcionario_id,medalha_id) VALUES('$( [Guid]::NewGuid().ToString() )','$tenantB','$employeeB','$medalB');
    RAISE EXCEPTION 'cross-tenant award insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.retiradas_itens(id,tenant_id,item_pedido_id,garcom_id,ambiente_id) VALUES('$( [Guid]::NewGuid().ToString() )','$tenantB','$itemB','$employeeB','$environmentB');
    RAISE EXCEPTION 'cross-tenant withdrawal insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END `$`$;
"@
  $script:roleSqlStage = 'MEDAL_RETIRADA_CROSS_TENANT_INSERT'
  Invoke-RoleSql $appRole $crossInsert | Out-Null
  $script:roleSqlStage = 'MEDAL_RETIRADA_CROSS_TENANT_DELETE'
  $crossDelete = Invoke-RoleSql $appRole "BEGIN; SET LOCAL app.current_tenant_id='$tenantA'; WITH removed_medal AS (DELETE FROM public.medalhas WHERE id='$medalB' RETURNING id), removed_award AS (DELETE FROM public.medalhas_garcons WHERE id='$awardB' RETURNING id), removed_retirada AS (DELETE FROM public.retiradas_itens WHERE id='$retiradaB' RETURNING id) SELECT (SELECT count(*) FROM removed_medal)::text||(SELECT count(*) FROM removed_award)::text||(SELECT count(*) FROM removed_retirada)::text; ROLLBACK;"
  if ($crossDelete -ne '000') { throw 'Cross-tenant DELETE was not filtered by FORCE RLS.' }
  $cleanupTables = @('retiradas_itens','medalhas_garcons','itens_pedido','pedidos','comandas','produtos','funcionarios','ambientes','medalhas')
  foreach ($tenantEntry in @(@{ Label='A'; Id=$tenantA }, @{ Label='B'; Id=$tenantB })) {
    foreach ($table in $cleanupTables) {
      $script:roleSqlStage = "CLEANUP_TENANT_$($tenantEntry.Label)_$table"
      $cleanupSql = "BEGIN; SET LOCAL app.current_tenant_id='$($tenantEntry.Id)'; DELETE FROM public.$table WHERE tenant_id='$($tenantEntry.Id)' RETURNING 1; COMMIT;"
      $deletedRows = Invoke-RoleSql $testRole $cleanupSql
      $deletedCount = @($deletedRows -split "`n" | Where-Object { $_.Trim() -eq '1' }).Count
      if ($deletedCount -ne 1) { throw "Tenant $($tenantEntry.Label) cleanup row count mismatch for $table; count suppressed." }
      Write-Log "RLS_FIXTURE_DELETE;TENANT=$($tenantEntry.Label);TABLE=$table;ROW_COUNT=$deletedCount;ROLE=NOBYPASSRLS;GUC=transaction_local"
    }
  }
  Write-Log 'RLS_FIXTURE_CLEANUP=expected_dependent_rows_deleted_A_B;tenant_root_rows=A_B_preserved_in_ephemeral_clone;cross_tenant_cleanup=none'
  Write-Log 'APP_ROLE_MEDALS_RETIRADAS_RLS=A/B/contextless/CRUD/cross-update-delete=PASS;FORCE_RLS_TABLES=5/5;APP_ROLE=NOBYPASSRLS'

  $hardDeleteTenant=[Guid]::NewGuid().ToString(); $hardDeleteAuthorization=[Guid]::NewGuid().ToString(); $hardDeleteActor=[Guid]::NewGuid().ToString()
  $script:roleSqlStage = 'HARD_DELETE_MARKER_TENANT_SEED'
  Invoke-RoleSql $testRole "BEGIN; SET LOCAL app.current_tenant_id='$hardDeleteTenant'; INSERT INTO public.tenants(id,nome,slug,status,plano) VALUES('$hardDeleteTenant','Hard-delete marker','op41-hd-$($hardDeleteTenant.Substring(0,8))','INATIVO','FREE'); COMMIT;" | Out-Null
  $script:roleSqlStage = 'HARD_DELETE_MARKER_AUTHORIZATION_SEED'
  Invoke-RoleSql $migrationRole @"
BEGIN;
INSERT INTO public.tenant_hard_delete_authorizations(id,tenant_id,tenant_slug_snapshot,tenant_name_snapshot,requested_by_user_id,requested_by_email,reason,deletion_report_snapshot,expires_at,used_at,used_by_user_id)
VALUES('$hardDeleteAuthorization','$hardDeleteTenant','op41-hd-$($hardDeleteTenant.Substring(0,8))','Hard-delete marker','$hardDeleteActor','synthetic-admin@example.test','synthetic retry proof','{"storageCleanup":{"state":"PENDING"}}'::jsonb,NOW(),NOW(),'$hardDeleteActor');
COMMIT;
"@ | Out-Null
  $script:roleSqlStage = 'HARD_DELETE_MARKER_TENANT_DELETE'
  Invoke-RoleSql $testRole "BEGIN; SET LOCAL app.current_tenant_id='$hardDeleteTenant'; DELETE FROM public.tenants WHERE id='$hardDeleteTenant'; COMMIT;" | Out-Null
  $markerRetained=(docker exec $container psql -U postgres -d $database -X -qAt -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM public.tenant_hard_delete_authorizations WHERE id='$hardDeleteAuthorization' AND tenant_id='$hardDeleteTenant' AND deletion_report_snapshot #>> '{storageCleanup,state}'='PENDING'" 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $markerRetained -ne '1') { throw 'Hard-delete authorization marker did not survive tenant deletion.' }
  $script:roleSqlStage = 'HARD_DELETE_MARKER_CAS'
  $markerCas=Invoke-RoleSql $migrationRole "UPDATE public.tenant_hard_delete_authorizations SET deletion_report_snapshot=jsonb_set(COALESCE(deletion_report_snapshot,'{}'::jsonb),'{storageCleanup}',jsonb_build_object('state','COMPLETED','completedAt',NOW()),true),updated_at=NOW() WHERE id='$hardDeleteAuthorization' AND tenant_id='$hardDeleteTenant' AND used_at IS NOT NULL AND deletion_report_snapshot #>> '{storageCleanup,state}'='PENDING' RETURNING id;"
  if ($markerCas -ne $hardDeleteAuthorization) { throw 'Hard-delete cleanup CAS did not transition exactly one pending marker.' }
  $markerState=(docker exec $container psql -U postgres -d $database -X -qAt -v ON_ERROR_STOP=1 -c "SELECT deletion_report_snapshot #>> '{storageCleanup,state}' FROM public.tenant_hard_delete_authorizations WHERE id='$hardDeleteAuthorization'" 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $markerState -ne 'COMPLETED') { throw 'Hard-delete cleanup marker did not persist the completed state.' }
  Write-Log 'HARD_DELETE_AUTH_MARKER=survives-tenant-delete;PENDING-to-COMPLETED-CAS=PASS;storage-prefix=not-exercised-in-this-SQL-proof'

  $testEnv=$common.Clone(); $testEnv.DB_USER=$testRole; $testEnv.DB_PASSWORD=$testPassword
  $jestConfig=@{ rootDir=$backend.Replace('\','/'); testRegex='test/integration/tenant-recovery-restore-synthetic\.postgres\.spec\.ts$'; transform=@{ '^.+\.(t|j)s$'=(Join-Path $sharedModules 'ts-jest').Replace('\','/') }; moduleNameMapper=@{ '^src/(.*)$'='<rootDir>/src/$1' } }
  [IO.File]::WriteAllText($jestConfigPath,(ConvertTo-Json -InputObject $jestConfig -Depth 8),[Text.UTF8Encoding]::new($false))
  if ($runRestorePostgresSuite) {
    $jestResult=Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',$jestConfigPath,'--runInBand','--no-cache','--runTestsByPath',(Join-Path $backend 'test/integration/tenant-recovery-restore-synthetic.postgres.spec.ts')) $testEnv
    if ($jestResult.ExitCode -ne 0) { throw "Restore Jest suite failed with exit $($jestResult.ExitCode); sanitized failure summary recorded." }
    Write-Log "RESTORE_JEST_EXIT=$($jestResult.ExitCode)"
  } else {
    $jestResult = [pscustomobject]@{ ExitCode = -1 }
    Write-Log 'RESTORE_JEST=SKIPPED;prior-proof=R30-4a364c3d;restore-source-unchanged'
  }
  if ($runSubscriptionRlsContextSuite) {
    $rlsSetupEnv = $common.Clone(); $rlsSetupEnv.DB_USER='postgres'; $rlsSetupEnv.DB_PASSWORD=$adminPassword
    $rlsResult=Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',(Join-Path $backend 'test/jest-integration.json'),'--runInBand','--no-cache','--runTestsByPath',(Join-Path $backend 'test/integration/subscription-rls.postgres.spec.ts')) $rlsSetupEnv
    Write-Log "SUBSCRIPTION_RLS_CONTEXT_POSTGRES_JEST_EXIT=$($rlsResult.ExitCode);OBSERVER_ROLE=setup_only;RLS_ASSERTION_ROLE=dedicated_NOBYPASS"
    $rlsFailed = $rlsResult.ExitCode -ne 0
  } else {
    $rlsResult = [pscustomobject]@{ ExitCode = -1 }
    $rlsFailed = $false
    Write-Log 'SUBSCRIPTION_RLS_CONTEXT_JEST=SKIPPED;prior-proof=R31-30f4e92f;spec-unchanged'
  }
  $lifecycleJsonPath = Join-Path $secretDirectory 'lifecycle-jest.json'
  Write-Log "LIFECYCLE_TEST_DB_USER=$($testEnv.DB_USER)"
  $lifecycleResult=Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',(Join-Path $backend 'test/jest-integration.json'),'--runInBand','--no-cache','--json','--outputFile',$lifecycleJsonPath,'--runTestsByPath',(Join-Path $backend 'test/integration/trial-lifecycle-orchestrator.postgres.spec.ts'),(Join-Path $backend 'test/integration/client-error-hard-delete-concurrency.postgres.spec.ts')) $testEnv
  Write-Log "TRIAL_HARD_DELETE_POSTGRES_JEST_EXIT=$($lifecycleResult.ExitCode)"
  $lifecycleFailed = $lifecycleResult.ExitCode -ne 0
  if ($lifecycleResult.ExitCode -ne 0) {
    if (Test-Path -LiteralPath $lifecycleJsonPath) {
      $report = Get-Content -LiteralPath $lifecycleJsonPath -Raw | ConvertFrom-Json
      foreach ($suite in @($report.testResults)) {
        foreach ($consoleEntry in @($suite.console)) {
          foreach ($diagnostic in [regex]::Matches([string]$consoleEntry.message, 'SAFE_TRIAL_(?:FAILURE|LIFECYCLE_COUNTS);[A-Za-z0-9_=;,-]+')) {
            Write-Log ('JEST_SAFE=' + $diagnostic.Value)
          }
        }
        foreach ($assertion in @($suite.assertionResults | Where-Object status -eq 'failed')) {
          $failure = [string]::Join("`n", $assertion.failureMessages)
          $explicitDiagnostic = [regex]::Match($failure, 'SAFE_TRIAL_FAILURE;[A-Za-z0-9_=;,-]+')
          if ($explicitDiagnostic.Success) { Write-Log ('JEST_SAFE=' + $explicitDiagnostic.Value) }
          $fileLine = 'unknown'
          if ($failure -match '(?<file>(?:trial-expiration-transition|trial-lifecycle-orchestrator|client-error-hard-delete-concurrency)\.postgres\.spec\.ts):(?<line>\d+)') { $fileLine = "$($Matches.file):$($Matches.line)" }
          $specPath = 'unknown'
          if ($assertion.fullName -match 'ClientErrorsService / TenantDeletionService') { $specPath = 'client-error-hard-delete-concurrency.postgres.spec.ts' }
          elseif ($assertion.fullName -match 'TrialExpirationTransitionService') { $specPath = 'trial-expiration-transition.postgres.spec.ts' }
          elseif ($assertion.fullName -match 'TrialLifecycleOrchestratorService') { $specPath = 'trial-lifecycle-orchestrator.postgres.spec.ts' }
          $kind = 'ASSERTION'
          if ($failure -match 'permission denied') { $kind = 'PERMISSION_DENIED' }
          elseif ($failure -match 'row-level security policy') { $kind = 'RLS_POLICY_VIOLATION' }
          elseif ($failure -match 'duplicate key value violates unique constraint') { $kind = 'UNIQUE_CONSTRAINT' }
          elseif ($failure -match 'must be owner of relation') { $kind = 'TRIGGER_OWNER' }
          elseif ($failure -match 'QueryFailedError') { $kind = 'QUERY_FAILED' }
          $safeRelation = 'NONE'
          if ($failure -match '(?i)permission denied for table "?([a-zA-Z0-9_]{1,63})"?') { $safeRelation = $Matches[1] }
          elseif ($failure -match '(?i)row-level security policy for table "?([a-zA-Z0-9_]{1,63})"?') { $safeRelation = $Matches[1] }
          elseif ($failure -match '(?i)must be owner of relation "?([a-zA-Z0-9_]{1,63})"?') { $safeRelation = $Matches[1] }
          $safeSqlState = 'NONE'
          if ($failure -match '(?i)(?:SQLSTATE|driverError\.code|code)\W*([0-9A-Z]{5})') { $safeSqlState = $Matches[1] }
          $safeConstraint = 'NONE'
          if ($failure -match '(?i)(?:constraint|constraint_name)\W+([a-zA-Z0-9_]{1,63})') { $safeConstraint = $Matches[1] }
          if ($safeRelation -eq 'NONE' -and $failure -match '(?i)(?:table|relation)\W+([a-zA-Z0-9_]{1,63})') { $safeRelation = $Matches[1] }
          $operation = 'UNKNOWN'
          if ($assertion.fullName -match '(?i)execute|batch|scheduler') { $operation = 'TRIAL_EXECUTE_OR_BATCH' }
          elseif ($assertion.fullName -match '(?i)paid activation') { $operation = 'CONCURRENT_PAID_ACTIVATION' }
          elseif ($assertion.fullName -match '(?i)hard.delete|delete.first') { $operation = 'HARD_DELETE_DELETE_FIRST' }
          $failureClass = 'NONE'
          if ($failure -match '(?<class>[A-Za-z_$][A-Za-z0-9_$.]{0,79}(?:Error|Exception))') { $failureClass = $Matches.class }
          $assertionSummary = Get-SafeAssertionSummary $failure
          Write-Log "LIFECYCLE_FAILURE_TEST=$($assertion.fullName -replace '[^A-Za-z0-9_ >./-]','?');SPEC=$specPath;OPERATION=$operation;KIND=$kind;CLASS=$failureClass;SQLSTATE=$safeSqlState;RELATION=$safeRelation;CONSTRAINT=$safeConstraint;ASSERTION_DATA=$assertionSummary;FRAME=$fileLine"
        }
      }
    }
    Remove-Item -LiteralPath $lifecycleJsonPath -Force -ErrorAction SilentlyContinue
  }
  Remove-Item -LiteralPath $lifecycleJsonPath -Force -ErrorAction SilentlyContinue
  Invoke-AdminSql "ALTER TABLE public.tenant_timeline_events OWNER TO $migrationRole;"
  Write-Log 'TEMP_TRIGGER_OWNER_RESTORED=tenant_timeline_events->migrationRole;LIFECYCLE_FIXTURES_COMPLETE=true'
  Invoke-AdminSql "REVOKE CREATE ON SCHEMA public FROM $testRole;"
  Write-Log 'TEST_ROLE_TEMPORARY_SETUP_PRIVILEGES=CREATE_SCHEMA_REVOKED_AFTER_TRIAL_HARD_DELETE_FIXTURES;TRIGGER=exact-tables-only;NOBYPASSRLS=true'
  Invoke-AdminSql "ALTER TABLE public.tenants OWNER TO $migrationRole;"
  $tenantOwnerCheck = (docker exec $container psql -U postgres -d $database -X -qAt -v ON_ERROR_STOP=1 -c "SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.tenants'::regclass" 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $tenantOwnerCheck -ne $migrationRole) { throw 'Synthetic tenant fixture ownership was not restored to migrationRole.' }
  Write-Log 'TENANT_FIXTURE_OWNER_RESTORED=migrationRole;appRole_ACL_unchanged=true;RLS_policy_unchanged=true'
  if ($runBillingCancelPostgresSuite) {
  $billingEnv = $common.Clone(); $billingEnv.DB_USER=$appRole; $billingEnv.DB_PASSWORD=$appPassword
  $billingEnv.DATABASE_URL=''; $billingEnv.OP41_PG_TEST_PORT=[string]$hostPort
  $billingEnv.APP_DB_HOST=$hostAddress; $billingEnv.APP_DB_PORT=[string]$hostPort; $billingEnv.APP_DB_USER=$appRole; $billingEnv.APP_DB_PASSWORD=$appPassword; $billingEnv.APP_DB_DATABASE=$database
  $billingEnv.OBSERVER_DB_HOST=$hostAddress; $billingEnv.OBSERVER_DB_PORT=[string]$hostPort; $billingEnv.OBSERVER_DB_USER=$testRole; $billingEnv.OBSERVER_DB_PASSWORD=$testPassword; $billingEnv.OBSERVER_DB_DATABASE=$database
  $billingEnv.OP41_MIGRATION_DB_HOST=$hostAddress; $billingEnv.OP41_MIGRATION_DB_PORT=[string]$hostPort; $billingEnv.OP41_MIGRATION_DB_USER=$migrationRole; $billingEnv.OP41_MIGRATION_DB_PASSWORD=$migrationPassword; $billingEnv.OP41_MIGRATION_DB_DATABASE=$database
  $billingJsonPath = Join-Path $secretDirectory 'billing-jest.json'
  $billingResult=Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',(Join-Path $backend 'test/jest-integration.json'),'--runInBand','--no-cache','--json','--outputFile',$billingJsonPath,'--runTestsByPath',(Join-Path $backend 'test/integration/preapproval-idempotency.postgres.spec.ts')) $billingEnv
  Write-Log "BILLING_CANCEL_POSTGRES_JEST_EXIT=$($billingResult.ExitCode)"
  if ($billingResult.ExitCode -ne 0) {
    if (Test-Path -LiteralPath $billingJsonPath) {
      $billingReport = Get-Content -LiteralPath $billingJsonPath -Raw | ConvertFrom-Json
      foreach ($suite in @($billingReport.testResults)) {
        foreach ($assertion in @($suite.assertionResults | Where-Object status -eq 'failed')) {
          $failure = [string]::Join("`n", $assertion.failureMessages)
          $fileLine = 'unknown'
          if ($failure -match '(?<file>preapproval-idempotency\.postgres\.spec\.ts):(?<line>\d+)') { $fileLine = "$($Matches.file):$($Matches.line)" }
          $safeRelation = 'NONE'
          if ($failure -match '(?i)permission denied for table "?([a-zA-Z0-9_]{1,63})"?') { $safeRelation = $Matches[1] }
          elseif ($failure -match '(?i)(?:table|relation)\W+([a-zA-Z0-9_]{1,63})') { $safeRelation = $Matches[1] }
          $safeSqlState = 'NONE'
          if ($failure -match '(?i)(?:SQLSTATE|driverError\.code|code)\W*([0-9A-Z]{5})') { $safeSqlState = $Matches[1] }
          $safeConstraint = 'NONE'
          if ($failure -match '(?i)(?:constraint|constraint_name)\W+([a-zA-Z0-9_]{1,63})') { $safeConstraint = $Matches[1] }
          $failureClass = 'ASSERTION'
          if ($failure -match '(?<class>[A-Za-z_$][A-Za-z0-9_$.]{0,79}(?:Error|Exception))') { $failureClass = $Matches.class }
          $assertionSummary = Get-SafeAssertionSummary $failure
          Write-Log "BILLING_FAILURE_TEST=$($assertion.fullName -replace '[^A-Za-z0-9_ >./-]','?');CLASS=$failureClass;SQLSTATE=$safeSqlState;RELATION=$safeRelation;CONSTRAINT=$safeConstraint;ASSERTION_DATA=$assertionSummary;FRAME=$fileLine"
        }
      }
    }
    Remove-Item -LiteralPath $billingJsonPath -Force -ErrorAction SilentlyContinue
    throw "Billing cancellation journal PostgreSQL suite failed with exit $($billingResult.ExitCode); sanitized failure summary recorded."
  }
  Remove-Item -LiteralPath $billingJsonPath -Force -ErrorAction SilentlyContinue
  } else {
    $billingResult = [pscustomobject]@{ ExitCode = 2 }
    Write-Log 'BILLING_CANCEL_POSTGRES_JEST=SKIPPED;reason=restart-cancellation-spec-contains-unstubbed-provider-mutation-method;no-provider-effects-run'
  }
  if ($lifecycleFailed) { throw "Trial/Pedido-adjacent/hard-delete PostgreSQL integration suite failed with exit $($lifecycleResult.ExitCode); sanitized test names recorded; Billing suite skipped for provider safety." }
  if ($rlsFailed) { throw "Subscription RLS context suite failed with exit $($rlsResult.ExitCode); sanitized summary recorded." }
  Assert-CandidateFrozen
  Write-Log "CANDIDATE_HEAD=$expectedHead`nPOSTGRES_IMAGE=$imageId`nCONTAINER=$container`nDATABASE=$database`nLOOPBACK_PORT=${hostAddress}:$hostPort`nVOLUME_MOUNTS=0;PGDATA_TMPFS=true`nMIGRATOR_APP_TEST=NOBYPASSRLS`nFORCE_RLS_TABLES=5/5`nAPP_ROLE_MEDAL_RETIRADA_RLS=A/B/contextless/CRUD/cross-write=PASS`nHARD_DELETE_AUTH_MARKER_CAS=PASS`nRESTORE_JEST_EXIT=$($jestResult.ExitCode)`nSUBSCRIPTION_RLS_CONTEXT_JEST_EXIT=$($rlsResult.ExitCode)`nTRIAL_HARD_DELETE_POSTGRES_JEST_EXIT=$($lifecycleResult.ExitCode)`nTRIAL_SERIALIZATION_40001_NORMALIZED_CONFLICT=ASSERTED`nROLLBACK_RETRY_STATE_TIMELINE_CACHE=ASSERTED`nBILLING_CANCEL_POSTGRES_JEST_EXIT=SKIPPED_PROVIDER_SAFETY`nCONTAINER_REMOVED=false"
  "PG17_RLS_RESTORE_TRIAL_SUBSCRIPTION_SUITE=PASS;BILLING=SKIPPED_PROVIDER_SAFETY;HEAD=$expectedHead;PORT=${hostAddress}:$hostPort;ROLES=NOBYPASSRLS"
} catch {
  Write-Log ('RESULT=FAIL;reason=' + $_.Exception.GetType().Name)
  throw $_
} finally {
  if ($containerCreated) { $state=(docker inspect $container --format '{{.State.Status}}' 2>$null | Out-String).Trim(); if ($state -eq 'running') { docker stop $container | Out-Null }; Write-Log 'CONTAINER_STOPPED=true;REMOVED=false' }
  if (Test-Path -LiteralPath $secretFile) { Remove-Item -LiteralPath $secretFile -Force }
  $adminPassword=$null; $migrationPassword=$null; $appPassword=$null; $testPassword=$null
}
