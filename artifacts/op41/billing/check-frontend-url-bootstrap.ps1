[CmdletBinding()]
param([Parameter(Mandatory = $true)][string]$BackendRoot)

$ErrorActionPreference = 'Stop'

$container = 'pubsystem-op41-billing-cron-pg-20261204-b'
$database = 'op41_billing_cancellation_test'
$role = 'op41_billing_runner'
$backend = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $BackendRoot).Path)
if (-not (Test-Path -LiteralPath (Join-Path $backend 'package.json') -PathType Leaf)) { throw 'Backend root must contain package.json.' }
$dbPassword = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(36))
$alterRole = "ALTER ROLE $role LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$dbPassword';"
$alterRole | docker exec -i $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not set isolated NOBYPASSRLS role password' }

$saved = @{}
foreach ($name in @('NODE_ENV','DB_HOST','DB_PORT','DB_USER','DB_PASSWORD','DB_DATABASE','DB_SSL','JWT_SECRET','FRONTEND_URL','REDIS_HOST','REDIS_PORT','DATABASE_URL','TS_NODE_TRANSPILE_ONLY')) {
  $item = Get-Item -Path "Env:$name" -ErrorAction SilentlyContinue
  $saved[$name] = if ($item) { [pscustomobject]@{ Exists = $true; Value = $item.Value } } else { [pscustomobject]@{ Exists = $false; Value = $null } }
}

$env:NODE_ENV = 'test'
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '55497'
$env:DB_USER = $role
$env:DB_PASSWORD = $dbPassword
$env:DB_DATABASE = $database
$env:DB_SSL = 'false'
$env:JWT_SECRET = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
$env:REDIS_HOST = '127.0.0.1'
$env:REDIS_PORT = '56399'
$env:TS_NODE_TRANSPILE_ONLY = '1'
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue

$nodeCode = @'
require('reflect-metadata');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('./src/app.module');
let timeout;
(async () => {
  timeout = setTimeout(() => {
    process.stdout.write('APP_CONTEXT_TIMEOUT\n');
    process.exit(2);
  }, 12000);
  try {
    const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
    clearTimeout(timeout);
    process.stdout.write('APP_CONTEXT_READY\n');
    await app.close();
  } catch (error) {
    clearTimeout(timeout);
    const message = String(error && error.message || error);
    const lines = message.split(/\r?\n/).filter((line) => /FRONTEND_URL|Config validation error/i.test(line));
    process.stdout.write('APP_CONTEXT_ERROR=' + (lines.join(' | ') || 'no FRONTEND_URL validation error') + '\n');
    process.exitCode = 0;
  }
})().catch(() => process.exit(3));
'@

try {
  Push-Location $backend
  try {
    Remove-Item Env:FRONTEND_URL -ErrorAction SilentlyContinue
    $nodeCode | node -r ts-node/register -r tsconfig-paths/register -
    if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne 2) { throw "AppModule without FRONTEND_URL failed unexpectedly with exit $LASTEXITCODE" }
    $missingResult = $LASTEXITCODE

    $env:FRONTEND_URL = 'http://127.0.0.1:3012'
    $nodeCode | node -r ts-node/register -r tsconfig-paths/register -
    $configuredResult = $LASTEXITCODE
    [pscustomobject]@{ MissingFrontendUrlExit = $missingResult; ConfiguredFrontendUrlExit = $configuredResult; ConfiguredUrl = 'loopback-only'; AppModuleSource = 'op39/billing-tenant-retry@52eb158b' } | ConvertTo-Json -Compress
  } finally { Pop-Location }
} finally {
  foreach ($name in $saved.Keys) {
    if ($saved[$name].Exists) { Set-Item -Path "Env:$name" -Value $saved[$name].Value }
    else { Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue }
  }
  Remove-Variable dbPassword,alterRole,nodeCode -ErrorAction SilentlyContinue
}
