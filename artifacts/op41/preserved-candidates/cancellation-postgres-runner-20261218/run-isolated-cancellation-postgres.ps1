$ErrorActionPreference = 'Stop'

$container = 'pubsystem-op41-billing-cron-pg-20261204-b'
$database = 'op41_billing_cancellation_test'
$role = 'op41_billing_runner'
$port = '55497'
$backend = 'C:\tmp\pubsystem-gate7-retomada-07\.worktrees\op34-billing-confirmation\backend'

$state = docker inspect $container --format '{{.State.Running}}'
if ($LASTEXITCODE -ne 0 -or $state -ne 'true') { throw 'Dedicated billing PostgreSQL container is not running' }

$bootstrapPassword = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(36))
$runnerPassword = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(36))
$env:PGPASSWORD = $bootstrapPassword

try {
  $ready = $false
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    docker exec $container pg_isready -U postgres -d postgres | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $ready) { throw 'Dedicated PostgreSQL did not become ready' }

  $existingRoleFlags = docker exec $container psql -U postgres -d postgres -Atqc "SELECT rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname='$role'"
  if ($LASTEXITCODE -ne 0) { throw 'Could not inspect isolated PostgreSQL role flags' }
  $existingRoleFlags = ($existingRoleFlags -join '').Trim()
  if (-not $existingRoleFlags) {
    $roleSql = "CREATE ROLE $role LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$runnerPassword';"
  } elseif ($existingRoleFlags -in @('false|false','f|f')) {
    $roleSql = "ALTER ROLE $role LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$runnerPassword';"
  } else { throw 'Existing test role has unsafe privilege flags' }
  $roleSql | docker exec -i $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Could not provision isolated NOBYPASSRLS test role' }

  $databaseExists = docker exec $container psql -U postgres -d postgres -Atqc "SELECT count(*) FROM pg_database WHERE datname='$database'"
  if ($LASTEXITCODE -ne 0) { throw 'Could not inspect isolated test database' }
  if (($databaseExists -join '').Trim() -eq '0') {
    $databaseSql = "CREATE DATABASE $database OWNER $role;"
    $databaseSql | docker exec -i $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create isolated billing test database' }
  }

  $roleFlags = docker exec $container psql -U postgres -d postgres -Atqc "SELECT rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname='$role'"
  if ($LASTEXITCODE -ne 0 -or ($roleFlags -join '').Trim() -notin @('false|false','f|f')) { throw 'Test role must be NOSUPERUSER and NOBYPASSRLS' }

  $saved = @{}
  foreach ($name in @('NODE_ENV','RUN_OP31_BILLING_CANCELLATION_PG','DB_HOST','DB_PORT','DB_DATABASE','DB_USER','DB_PASSWORD','DB_SSL','DATABASE_URL','FRONTEND_URL')) {
    $item = Get-Item -Path "Env:$name" -ErrorAction SilentlyContinue
    $saved[$name] = if ($item) { [pscustomobject]@{ Exists = $true; Value = $item.Value } } else { [pscustomobject]@{ Exists = $false; Value = $null } }
  }

  $env:NODE_ENV = 'test'
  $env:RUN_OP31_BILLING_CANCELLATION_PG = 'true'
  $env:DB_HOST = '127.0.0.1'
  $env:DB_PORT = $port
  $env:DB_DATABASE = $database
  $env:DB_USER = $role
  $env:DB_PASSWORD = $runnerPassword
  $env:DB_SSL = 'false'
  $env:FRONTEND_URL = 'http://127.0.0.1:3012'
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue

  Push-Location $backend
  try {
    .\node_modules\.bin\jest.cmd --config ./test/jest-integration.json --runInBand --no-cache test/integration/payment-cancellation-policy.postgres.spec.ts
    if ($LASTEXITCODE -ne 0) { throw "PostgreSQL cancellation integration suite failed with exit $LASTEXITCODE" }
  } finally {
    Pop-Location
    foreach ($name in $saved.Keys) {
      if ($saved[$name].Exists) { Set-Item -Path "Env:$name" -Value $saved[$name].Value }
      else { Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue }
    }
  }
} finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue
  Remove-Variable bootstrapPassword,runnerPassword,setupSql -ErrorAction SilentlyContinue
}
