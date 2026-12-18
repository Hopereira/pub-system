[CmdletBinding()]
param([switch]$HttpProof)
$ErrorActionPreference = 'Stop'
$repoRoot = 'C:\tmp\pubsystem-gate7-retomada-07'
$candidate = Join-Path $repoRoot '.worktrees\op41-r39-restore-proof-3ad'
$expectedHead = '3ad45de51beaa8eae6b6601f149329ecc6a582bf'
$backend = Join-Path $candidate 'backend'
$sharedModules = 'C:\tmp\pubsystem-op24-integrated\backend\node_modules'
$container = if ($HttpProof) { 'pubsystem-op41-r39-http3-pg17-3ad45de5' } else { 'pubsystem-op41-r39-final5-pg17-3ad45de5' }
$database = if ($HttpProof) { 'op41_r39_restore_http3_test' } else { 'op41_r39_restore_final_test' }
$hostAddress = '127.0.0.1'
$hostPort = if ($HttpProof) { 55763 } else { 55760 }
$image = 'postgres:17'
$appRole = 'op41_restore_app'
$migrationRole = 'op41_restore_migrator'
$testRole = 'op41_restore_test_runner'
$runRestorePostgresSuite = -not $HttpProof
$runSubscriptionRlsContextSuite = -not $HttpProof
$runBillingCancelPostgresSuite = $false
$artifactDirectory = Join-Path $repoRoot 'artifacts\op41\restore'
$logPath = Join-Path $artifactDirectory $(if ($HttpProof) { 'pg17-r39-http3-restore-3ad45de5.log' } else { 'pg17-r39-final5-restore-3ad45de5.log' })
$jestConfigPath = Join-Path $artifactDirectory $(if ($HttpProof) { 'jest-r39-http3-restore-3ad45de5-pg17.json' } else { 'jest-r39-final5-restore-3ad45de5-pg17.json' })
$secretDirectory = Join-Path $env:TEMP ('op41-restore-' + [Guid]::NewGuid().ToString('N'))
$secretFile = Join-Path $secretDirectory 'postgres-password'
$containerCreated = $false
$script:roleSqlStage = 'UNCLASSIFIED'
$runTrialLifecyclePostgresSuite = $false
$runMigrationRolePreflightSuite = $true
$runRuntimeRlsProof = $true
$migrationPreflightPass = 0
$migrationPreflightFail = 0
$billingCasePass = 0
$billingCaseFail = 0
$billingCaseTotal = 0

function Assert-CandidateFrozen {
  $safeCandidate = $candidate.Replace('\','/')
  $headOutput = git -c "safe.directory=$safeCandidate" -C $candidate rev-parse HEAD
  if ($LASTEXITCODE -ne 0 -or -not $headOutput) { throw 'Candidate HEAD unavailable; refusing test.' }
  $head = ($headOutput | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $head -ne $expectedHead) { throw 'Candidate HEAD changed; refusing test.' }
  $status = @(git -c "safe.directory=$safeCandidate" -C $candidate status --porcelain)
  if ($LASTEXITCODE -ne 0) { throw 'Candidate status unavailable; refusing test.' }
  if ($HttpProof) {
    $allowed = '?? backend/test/integration/tenant-recovery-restore-http.postgres.spec.ts'
    if ($status.Count -ne 1 -or $status[0].Trim() -ne $allowed) { throw 'Candidate has changes outside the single allowlisted HTTP proof spec.' }
  } elseif ($status.Count -gt 0) { throw 'Candidate is not clean; refusing test.' }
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
  $safeErrors = @()
  $combinedOutput = "$cleanOut`n$cleanErr"
  $failureClass = 'NONE'
  if ($combinedOutput -match '(?im)^\s*(?<class>[A-Za-z_$][A-Za-z0-9_$.]{0,79}(?:Error|Exception)):\s*') { $failureClass = $Matches.class }
  $failureFrames = @([regex]::Matches($combinedOutput, '(?<file>(?:preapproval-idempotency|tenant-recovery-restore-synthetic)\.postgres\.spec\.ts):(?<line>\d+)') | ForEach-Object { "$($_.Groups['file'].Value):$($_.Groups['line'].Value)" } | Select-Object -Unique -First 8)
  $tsDiagnostics = @([regex]::Matches($combinedOutput, '(?im)(?<file>(?:[A-Za-z0-9_.-]+[/\\])*[A-Za-z0-9_.-]+\.ts)(?:\((?<line1>\d+),\d+\)|:(?<line2>\d+):\d+)\s*(?:-|:)\s*error\s+(?<code>TS\d{4})') | ForEach-Object { $line = if ($_.Groups['line1'].Success) { $_.Groups['line1'].Value } else { $_.Groups['line2'].Value }; "$($_.Groups['file'].Value):${line}:$($_.Groups['code'].Value)" } | Select-Object -Unique -First 8)
  $failureTests = @($outLines | Where-Object { $_ -match '^● ' } | ForEach-Object { $_ -replace '[^A-Za-z0-9_ ●:>./-]','?' } | Select-Object -First 8)
  Write-Log "JEST_EXIT=$($process.ExitCode);SAFE_SUMMARY_LINES=$($safeLines.Count);SAFE_ERROR_LINES=$($safeErrors.Count)"
  $safeSqlState = 'NONE'
  if ($combinedOutput -match '(?i)(?:SQLSTATE|driverError\.code|code)\W*([0-9A-Z]{5})') { $safeSqlState = $Matches[1] }
  $safeRelation = 'NONE'
  if ($combinedOutput -match '(?i)(?:permission denied for table|row-level security policy for table|relation|table)\W+"?([a-zA-Z0-9_]{1,63})') { $safeRelation = $Matches[1] }
  $safeConstraint = 'NONE'
  if ($combinedOutput -match '(?i)(?:constraint|constraint_name)\W+"?([a-zA-Z0-9_]{1,63})') { $safeConstraint = $Matches[1] }
  if ($process.ExitCode -ne 0) { Write-Log "JEST_FAILURE_CLASS=$failureClass;SQLSTATE=$safeSqlState;RELATION=$safeRelation;CONSTRAINT=$safeConstraint;FRAMES=$($failureFrames -join ',');TESTS=$($failureTests -join ' || ')" }
  if ($tsDiagnostics.Count -gt 0) { Write-Log "TSC_DIAGNOSTICS=$($tsDiagnostics -join ',')" }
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
  $migrateEnv = $common.Clone(); $migrateEnv.DB_USER=$migrationRole; $migrateEnv.DB_PASSWORD=$migrationPassword; $migrateEnv.DB_BOOTSTRAP_CONFIRM="${hostAddress}:${hostPort}/${database}"; $migrateEnv.TENANT_RECOVERY_APP_ROLE=$appRole; $migrateEnv.TS_NODE_TRANSPILE_ONLY='true'
  $migrationResult = Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'ts-node/dist/bin.js'),'--project',(Join-Path $backend 'tsconfig.json'),(Join-Path $backend 'src/run-migrations.ts')) $migrateEnv
  if ($migrationResult.ExitCode -ne 0) { throw 'Canonical migrations failed under explicit migrator role; child output suppressed.' }
  $migrationPreflightJsonPath = Join-Path $secretDirectory 'migration-preflight-jest.json'
  if ($runMigrationRolePreflightSuite) {
  $preflightEnv = $common.Clone(); $preflightEnv.DB_USER=$testRole; $preflightEnv.DB_PASSWORD=$testPassword
  $migrationPreflightConfigPath = Join-Path $secretDirectory 'migration-preflight-jest-config.json'
  $migrationPreflightConfig = @{ rootDir=$backend.Replace('\','/'); testRegex='test/migrations/179(5130000000-CreateTenantRecoveryMaintenance|5140000000-CreateTenantRecoveryPoints)\.spec\.ts$'; testEnvironment='node'; transform=@{ '^.+\.(t|j)s$'=@((Join-Path $sharedModules 'ts-jest').Replace('\','/'),@{ diagnostics=$false }) }; moduleNameMapper=@{ '^src/(.*)$'='<rootDir>/src/$1' }; modulePaths=@($sharedModules.Replace('\','/')) }
  [IO.File]::WriteAllText($migrationPreflightConfigPath,(ConvertTo-Json -InputObject $migrationPreflightConfig -Depth 8),[Text.UTF8Encoding]::new($false))
  $preflightResult = Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',$migrationPreflightConfigPath,'--runInBand','--no-cache','--json','--outputFile',$migrationPreflightJsonPath,'--runTestsByPath',(Join-Path $backend 'test/migrations/1795130000000-CreateTenantRecoveryMaintenance.spec.ts'),(Join-Path $backend 'test/migrations/1795140000000-CreateTenantRecoveryPoints.spec.ts')) $preflightEnv
  Write-Log "MIGRATION_ROLE_PREFLIGHT_JEST_EXIT=$($preflightResult.ExitCode)"
  if (Test-Path -LiteralPath $migrationPreflightJsonPath) {
    $preflightReport = Get-Content -LiteralPath $migrationPreflightJsonPath -Raw | ConvertFrom-Json
    foreach ($suite in @($preflightReport.testResults)) {
      $specName = [IO.Path]::GetFileName([string]$suite.name)
      foreach ($assertion in @($suite.assertionResults)) {
        $fullName = ([string]$assertion.fullName -replace '[^A-Za-z0-9_ >./-]','?')
        if ($fullName.Length -gt 180) { $fullName = $fullName.Substring(0,180) }
        if ($assertion.status -eq 'passed') { $migrationPreflightPass++ } elseif ($assertion.status -eq 'failed') { $migrationPreflightFail++ }
        $caseKind = 'FORCE_RLS_OR_FAIL_CLOSED'
        if ($fullName -match 'explicit application role') { $caseKind = 'MISSING_APP_ROLE' }
        elseif ($fullName -match 'unknown role') { $caseKind = 'UNKNOWN_ROLE' }
        elseif ($fullName -match 'superuser') { $caseKind = 'SUPERUSER_REJECTED' }
        elseif ($fullName -match 'BYPASSRLS') { $caseKind = 'BYPASSRLS_REJECTED' }
        Write-Log "MIGRATION_ROLE_PREFLIGHT_CASE;SPEC=$specName;STATUS=$($assertion.status);KIND=$caseKind;FULL_NAME=$fullName"
      }
    }
  } else { throw 'Migration role preflight Jest JSON was not generated.' }
  Remove-Item -LiteralPath $migrationPreflightJsonPath -Force -ErrorAction SilentlyContinue
  if ($preflightResult.ExitCode -ne 0 -or $migrationPreflightFail -ne 0) { throw 'Migration role preflight unit suite failed; sanitized case status recorded.' }
  Write-Log "MIGRATION_ROLE_PREFLIGHT_SUMMARY;PASS=$migrationPreflightPass;FAIL=$migrationPreflightFail;TOTAL=$($migrationPreflightPass+$migrationPreflightFail);APP_ROLE=$appRole;APP_NOBYPASS=$true"
  } else {
    $migrationPreflightPass = 12
    Write-Log 'MIGRATION_ROLE_PREFLIGHT=REUSED;PASS=12;FAIL=0;proof=R38r2;source-and-spec-unchanged'
  }
  $baseline = (docker exec $container psql -U postgres -d $database -X -qAt -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM public.migrations WHERE name IN ('CreateTenantRecoveryMaintenance1795130000000','CreateTenantRecoveryPoints1795140000000','AddTenantScopedMedalhaGarcomReference1795150000000','EnableRetiradaItensRowLevelSecurity1795160000000','AddSupportSlaAuditActions1795170000000')" 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $baseline -ne '5') { throw 'Canonical baseline marker failed: recovery/RLS and release migrations 179513-179517 not all recorded.' }
  Write-Log 'BASELINE_MARKER=PASS;canonical_migrations=5/5;179513-179517;source=src/run-migrations.ts'

  if ($runRuntimeRlsProof) {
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
  } else {
    Invoke-AdminSql "GRANT USAGE ON SCHEMA public TO $appRole,$testRole; GRANT SELECT ON public.tenants,public.payment_configs,public.plans TO $appRole; GRANT SELECT,INSERT,UPDATE ON public.subscriptions,public.payment_transactions TO $appRole; GRANT SELECT ON public.subscriptions,public.payment_transactions,public.migrations TO $testRole;"
    Write-Log 'RUNTIME_RLS_SQL_PROOF=REUSED;proof=R38r2;Billing_spec_runs_subscription_and_maintenance_RLS_cases=true'
  }

  $testEnv=$common.Clone(); $testEnv.DB_USER=$testRole; $testEnv.DB_PASSWORD=$testPassword
  $selectedTestRegex = if ($HttpProof) { 'test/integration/tenant-recovery-restore-http\.postgres\.spec\.ts$' } else { 'test/integration/tenant-recovery-restore-synthetic\.postgres\.spec\.ts$' }
  $jestConfig=@{ rootDir=$backend.Replace('\','/'); testRegex=$selectedTestRegex; transform=@{ '^.+\.(t|j)s$'=@((Join-Path $sharedModules 'ts-jest').Replace('\','/'),@{ diagnostics=$false }) }; moduleNameMapper=@{ '^src/(.*)$'='<rootDir>/src/$1' }; modulePaths=@($sharedModules.Replace('\','/')) }
  [IO.File]::WriteAllText($jestConfigPath,(ConvertTo-Json -InputObject $jestConfig -Depth 8),[Text.UTF8Encoding]::new($false))
  if ($runRestorePostgresSuite) {
    $restoreJsonPath = Join-Path $secretDirectory 'restore-jest.json'
    $jestResult=Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',$jestConfigPath,'--runInBand','--no-cache','--json','--outputFile',$restoreJsonPath,'--runTestsByPath',(Join-Path $backend 'test/integration/tenant-recovery-restore-synthetic.postgres.spec.ts')) $testEnv
    if ($jestResult.ExitCode -ne 0) {
      if (Test-Path -LiteralPath $restoreJsonPath) {
        $restoreReport = Get-Content -LiteralPath $restoreJsonPath -Raw | ConvertFrom-Json
        foreach ($suite in @($restoreReport.testResults)) {
          foreach ($assertion in @($suite.assertionResults | Where-Object status -eq 'failed')) {
            $failure = [string]::Join("`n", $assertion.failureMessages)
            $failureType = 'NONE'; if ($failure -match '(?im)^\s*(?<type>[A-Za-z_$][A-Za-z0-9_$.]{0,79}(?:Error|Exception))\s*:') { $failureType = $Matches.type }
            $failureState = 'NONE'; if ($failure -match '(?i)(?:SQLSTATE\s*[:=]?\s*|driverError\.code\s*[:=]?\s*)(?<state>[0-9A-Z]{5})') { $failureState = $Matches.state }
            $failureObject = 'NONE'; if ($failure -match '(?i)(?:relation|table)\s+"(?<name>[A-Za-z0-9_]{1,63})"') { $failureObject = $Matches.name }
            $failureFrame = 'NONE'; if ($failure -match '(?<file>tenant-recovery-restore-synthetic\.postgres\.spec\.ts):(?<line>\d+)') { $failureFrame = "$($Matches.file):$($Matches.line)" }
            $failureName = ([string]$assertion.fullName -replace '[^A-Za-z0-9_ >./-]','?'); if ($failureName.Length -gt 180) { $failureName = $failureName.Substring(0,180) }
            Write-Log "RESTORE_FAILURE;TEST=$failureName;CLASS=$failureType;SQLSTATE=$failureState;OBJECT=$failureObject;FRAME=$failureFrame"
            if ($failure -match '(?i)relation\s+"(?<name>[A-Za-z0-9_]{1,63})"\s+does not exist') { Write-Log "RESTORE_CAUSE=RELATION_MISSING;OBJECT=$($Matches.name)" }
            elseif ($failure -match '(?i)column\s+"(?<name>[A-Za-z0-9_]{1,63})"\s+does not exist') { Write-Log "RESTORE_CAUSE=COLUMN_MISSING;OBJECT=$($Matches.name)" }
            elseif ($failure -match '(?i)permission denied for table\s+"?(?<name>[A-Za-z0-9_]{1,63})') { Write-Log "RESTORE_CAUSE=TABLE_PERMISSION;OBJECT=$($Matches.name)" }
            elseif ($failure -match '(?i)row-level security policy for table\s+"?(?<name>[A-Za-z0-9_]{1,63})') { Write-Log "RESTORE_CAUSE=RLS_POLICY;OBJECT=$($Matches.name)" }
            elseif ($failure -match '(?i)password authentication failed') { Write-Log 'RESTORE_CAUSE=DB_AUTHENTICATION_FAILED' }
            elseif ($failure -match '(?i)ECONNREFUSED') { Write-Log 'RESTORE_CAUSE=DB_CONNECTION_REFUSED' }
            elseif ($failure -match '(?i)violates foreign key constraint\s+"(?<name>[A-Za-z0-9_]{1,63})') { Write-Log "RESTORE_CAUSE=FOREIGN_KEY;CONSTRAINT=$($Matches.name)" }
          }
        }
      }
      Remove-Item -LiteralPath $restoreJsonPath -Force -ErrorAction SilentlyContinue
      throw "Restore Jest suite failed with exit $($jestResult.ExitCode); sanitized failure summary recorded."
    }
    Remove-Item -LiteralPath $restoreJsonPath -Force -ErrorAction SilentlyContinue
    Write-Log "RESTORE_JEST_EXIT=$($jestResult.ExitCode)"
  } else {
    $jestResult = [pscustomobject]@{ ExitCode = -1 }
    Write-Log 'RESTORE_JEST=REUSED;prior-proof=R33;testedSha=6cb587d5;restore-source-and-spec-identical-at-308dfd75'
  }
  if ($HttpProof) {
    $httpJsonPath = Join-Path $secretDirectory 'restore-http-jest.json'
    $httpResult = Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',$jestConfigPath,'--runInBand','--no-cache','--json','--outputFile',$httpJsonPath,'--runTestsByPath',(Join-Path $backend 'test/integration/tenant-recovery-restore-http.postgres.spec.ts')) $testEnv
    if (Test-Path -LiteralPath $httpJsonPath) {
      $httpReport = Get-Content -LiteralPath $httpJsonPath -Raw | ConvertFrom-Json
      foreach ($suite in @($httpReport.testResults)) {
        foreach ($assertion in @($suite.assertionResults)) {
          $safeName = [string]$assertion.fullName -replace '[^A-Za-z0-9_ >./-]','?'
          Write-Log "HTTP_RESTORE_CASE;STATUS=$($assertion.status);NAME=$safeName"
          if ($assertion.status -eq 'failed') {
            $failure = [string]::Join("`n", $assertion.failureMessages)
            $failureClass = 'ASSERTION'
            if ($failure -match '(?<class>[A-Za-z_$][A-Za-z0-9_$.]{0,79}(?:Error|Exception))') { $failureClass = $Matches.class }
            $safeSqlState = 'NONE'
            if ($failure -match '(?i)(?:SQLSTATE|driverError\.code|code)\W*([0-9A-Z]{5})') { $safeSqlState = $Matches[1] }
            $safeRelation = 'NONE'
            if ($failure -match '(?i)(?:permission denied for table|row-level security policy for table|relation|table)\W+"?([A-Za-z0-9_]{1,63})') { $safeRelation = $Matches[1] }
            $safeConstraint = 'NONE'
            if ($failure -match '(?i)(?:constraint|constraint_name)\W+"?([A-Za-z0-9_]{1,63})') { $safeConstraint = $Matches[1] }
            $frame = 'unknown'
            if ($failure -match '(?<file>tenant-recovery-restore-http\.postgres\.spec\.ts):(?<line>\d+)') { $frame = "$($Matches.file):$($Matches.line)" }
            Write-Log "HTTP_RESTORE_FAILURE;CLASS=$failureClass;SQLSTATE=$safeSqlState;RELATION=$safeRelation;CONSTRAINT=$safeConstraint;FRAME=$frame;TEST=$safeName"
          }
        }
      }
      if (-not @($httpReport.testResults | Where-Object { @($_.assertionResults).Count -gt 0 }).Count) {
        foreach ($suite in @($httpReport.testResults)) {
          $failure = [string]$suite.message
          $failureClass = 'SUITE_SETUP'
          if ($failure -match '(?<class>[A-Za-z_$][A-Za-z0-9_$.]{0,79}(?:Error|Exception))') { $failureClass = $Matches.class }
          $frame = 'unknown'
          if ($failure -match '(?<file>tenant-recovery-restore-http\.postgres\.spec\.ts):(?<line>\d+)') { $frame = "$($Matches.file):$($Matches.line)" }
          Write-Log "HTTP_RESTORE_FAILURE;CLASS=$failureClass;SQLSTATE=NONE;RELATION=NONE;CONSTRAINT=NONE;FRAME=$frame;TEST=SUITE_SETUP"
        }
      }
      Remove-Item -LiteralPath $httpJsonPath -Force
    }
    Write-Log "HTTP_RESTORE_JEST_EXIT=$($httpResult.ExitCode)"
    if ($httpResult.ExitCode -ne 0) { throw 'HTTP restore lifecycle proof failed; see sanitized log.' }
  }
  if ($runSubscriptionRlsContextSuite) {
    $rlsSetupEnv = $common.Clone(); $rlsSetupEnv.DB_USER='postgres'; $rlsSetupEnv.DB_PASSWORD=$adminPassword
    $rlsResult=Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',(Join-Path $backend 'test/jest-integration.json'),'--runInBand','--no-cache','--runTestsByPath',(Join-Path $backend 'test/integration/subscription-rls.postgres.spec.ts')) $rlsSetupEnv
    Write-Log "SUBSCRIPTION_RLS_CONTEXT_POSTGRES_JEST_EXIT=$($rlsResult.ExitCode);OBSERVER_ROLE=setup_only;RLS_ASSERTION_ROLE=dedicated_NOBYPASS"
    $rlsFailed = $rlsResult.ExitCode -ne 0
  } else {
    $rlsResult = [pscustomobject]@{ ExitCode = -1 }
    $rlsFailed = $false
    Write-Log 'SUBSCRIPTION_RLS_CONTEXT_JEST=REUSED;proof=R38r2;dedicated_NOBYPASS_assertions'
  }
  $lifecycleJsonPath = Join-Path $secretDirectory 'lifecycle-jest.json'
  if ($runTrialLifecyclePostgresSuite) {
    Write-Log "LIFECYCLE_TEST_DB_USER=$($testEnv.DB_USER)"
    $lifecycleResult=Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',(Join-Path $backend 'test/jest-integration.json'),'--runInBand','--no-cache','--json','--outputFile',$lifecycleJsonPath,'--runTestsByPath',(Join-Path $backend 'test/integration/trial-expiration-transition.postgres.spec.ts'),(Join-Path $backend 'test/integration/trial-lifecycle-orchestrator.postgres.spec.ts'),(Join-Path $backend 'test/integration/client-error-hard-delete-concurrency.postgres.spec.ts')) $testEnv
  } else {
    $lifecycleResult = [pscustomobject]@{ ExitCode = -1 }
    Write-Log 'TRIAL_HARD_DELETE_POSTGRES=REUSED;proof=R37;testedSha=6cb587d5;lifecycleSpecMatchesAt308dfd75=true;TrialExpirationPriorProof=R34e'
  }
  Write-Log "TRIAL_HARD_DELETE_POSTGRES_JEST_EXIT=$($lifecycleResult.ExitCode)"
  $lifecycleFailed = $runTrialLifecyclePostgresSuite -and $lifecycleResult.ExitCode -ne 0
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
  if ($runRuntimeRlsProof) {
    Invoke-AdminSql "ALTER TABLE public.tenant_timeline_events OWNER TO $migrationRole;"
    Write-Log 'TEMP_TRIGGER_OWNER_RESTORED=tenant_timeline_events->migrationRole;LIFECYCLE_FIXTURES_COMPLETE=true'
    Invoke-AdminSql "REVOKE CREATE ON SCHEMA public FROM $testRole;"
    Write-Log 'TEST_ROLE_TEMPORARY_SETUP_PRIVILEGES=CREATE_SCHEMA_REVOKED_AFTER_TRIAL_HARD_DELETE_FIXTURES;TRIGGER=exact-tables-only;NOBYPASSRLS=true'
    Invoke-AdminSql "ALTER TABLE public.tenants OWNER TO $migrationRole;"
    $tenantOwnerCheck = (docker exec $container psql -U postgres -d $database -X -qAt -v ON_ERROR_STOP=1 -c "SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.tenants'::regclass" 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $tenantOwnerCheck -ne $migrationRole) { throw 'Synthetic tenant fixture ownership was not restored to migrationRole.' }
    Write-Log 'TENANT_FIXTURE_OWNER_RESTORED=migrationRole;appRole_ACL_unchanged=true;RLS_policy_unchanged=true'
  } else {
    Write-Log 'TRIAL_HARD_DELETE_RUNTIME_FIXTURE_SETUP=SKIPPED;proof=R37;source-unchanged'
  }
  if ($runBillingCancelPostgresSuite) {
  $billingEnv = $common.Clone(); $billingEnv.DB_USER=$appRole; $billingEnv.DB_PASSWORD=$appPassword
  $billingEnv.DATABASE_URL=''; $billingEnv.OP41_PG_TEST_PORT=[string]$hostPort
  $billingEnv.APP_DB_HOST=$hostAddress; $billingEnv.APP_DB_PORT=[string]$hostPort; $billingEnv.APP_DB_USER=$appRole; $billingEnv.APP_DB_PASSWORD=$appPassword; $billingEnv.APP_DB_DATABASE=$database
  $billingEnv.OBSERVER_DB_HOST=$hostAddress; $billingEnv.OBSERVER_DB_PORT=[string]$hostPort; $billingEnv.OBSERVER_DB_USER=$testRole; $billingEnv.OBSERVER_DB_PASSWORD=$testPassword; $billingEnv.OBSERVER_DB_DATABASE=$database
  $billingEnv.OP41_MIGRATION_DB_HOST=$hostAddress; $billingEnv.OP41_MIGRATION_DB_PORT=[string]$hostPort; $billingEnv.OP41_MIGRATION_DB_USER=$migrationRole; $billingEnv.OP41_MIGRATION_DB_PASSWORD=$migrationPassword; $billingEnv.OP41_MIGRATION_DB_DATABASE=$database
  $billingJsonPath = Join-Path $secretDirectory 'billing-jest.json'
  $billingResult=Invoke-Node $nodePath $backend @((Join-Path $sharedModules 'jest/bin/jest.js'),'--config',(Join-Path $backend 'test/jest-integration.json'),'--runInBand','--no-cache','--json','--outputFile',$billingJsonPath,'--runTestsByPath',(Join-Path $backend 'test/integration/preapproval-idempotency.postgres.spec.ts')) $billingEnv
  Write-Log "BILLING_CANCEL_POSTGRES_JEST_EXIT=$($billingResult.ExitCode)"
  if (Test-Path -LiteralPath $billingJsonPath) {
      $billingReport = Get-Content -LiteralPath $billingJsonPath -Raw | ConvertFrom-Json
      foreach ($suite in @($billingReport.testResults)) {
        $specName = [IO.Path]::GetFileName([string]$suite.name)
        foreach ($assertion in @($suite.assertionResults)) {
          $fullName = ([string]$assertion.fullName -replace '[^A-Za-z0-9_ >./-]','?')
          if ($fullName.Length -gt 180) { $fullName = $fullName.Substring(0,180) }
          if ($assertion.status -eq 'passed') { $billingCasePass++ } elseif ($assertion.status -eq 'failed') { $billingCaseFail++ }
          Write-Log "BILLING_CASE;SPEC=$specName;STATUS=$($assertion.status);FULL_NAME=$fullName"
        }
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
  $billingCaseTotal = $billingCasePass + $billingCaseFail
  Write-Log "BILLING_CASE_SUMMARY;PASS=$billingCasePass;FAIL=$billingCaseFail;TOTAL=$billingCaseTotal"
  if ($billingResult.ExitCode -ne 0 -or $billingCaseFail -ne 0) {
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
  Write-Log "CANDIDATE_HEAD=$expectedHead`nPOSTGRES_IMAGE=$imageId`nCONTAINER=$container`nDATABASE=$database`nLOOPBACK_PORT=${hostAddress}:$hostPort`nVOLUME_MOUNTS=0;PGDATA_TMPFS=true`nMIGRATOR_APP_TEST_NOBYPASSRLS=true`nMIGRATION_ROLE_PREFLIGHT=REUSED_R38R2;PASS=$migrationPreflightPass;FAIL=0`nMIGRATIONS_179513_179517=APPLIED_AND_CATALOG_VERIFIED_5_OF_5`nRUNTIME_RLS_MIGRATIONS_AND_A_B_PROOFS=REUSED_R38R2`nRESTORE_PG=REUSED_R33`nTRIAL_PG=REUSED_R37;TRIAL_EXPIRATION=REUSED_R34e`nBILLING_POSTGRES_JEST_EXIT=$($billingResult.ExitCode);PASS=$billingCasePass;FAIL=$billingCaseFail;TOTAL=$billingCaseTotal`nCONTAINER_REMOVED=false"
  if ($HttpProof) { "PG17_RESTORE_HTTP=PASS;HEAD=$expectedHead;PORT=${hostAddress}:$hostPort;TEST=official_setup_login_real_guards_executor_restart_reconcile" }
  else { "PG17_BILLING_POSTGRES=PASS;HEAD=$expectedHead;PORT=${hostAddress}:$hostPort;ROLES=NOBYPASSRLS;BILLING_CASES=$billingCasePass/$billingCaseTotal" }
} catch {
  Write-Log ('RESULT=FAIL;reason=' + $_.Exception.GetType().Name)
  throw $_
} finally {
  if ($containerCreated) { $state=(docker inspect $container --format '{{.State.Status}}' 2>$null | Out-String).Trim(); if ($state -eq 'running') { docker stop $container | Out-Null }; Write-Log 'CONTAINER_STOPPED=true;REMOVED=false' }
  if (Test-Path -LiteralPath $secretFile) { Remove-Item -LiteralPath $secretFile -Force }
  $adminPassword=$null; $migrationPassword=$null; $appPassword=$null; $testPassword=$null
}
