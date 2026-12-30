param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[A-Za-z0-9_-]+_test$')]
    [string]$SourceDbName,
    [Parameter(Mandatory = $true)]
    [ValidatePattern('(?i)(test|ci|restore|synthetic)')]
    [string]$ContainerName,
    [string]$DbUser = 'postgres',
    [string]$PsqlPath = 'psql',
    [string]$PgDumpPath = 'pg_dump'
)

$ErrorActionPreference = 'Stop'

if ($SourceDbName -notmatch '^[A-Za-z0-9_-]+_test$') {
    throw 'Refusing backup validation: source database must be a disposable *_test database.'
}
$token = [guid]::NewGuid().ToString('N')
$restoreDbName = "pubsystem_restore_${token}_test"
$backupPath = Join-Path ([System.IO.Path]::GetTempPath()) "${restoreDbName}.sql"
$createdByThisRun = $false

function Invoke-Psql {
    param([string]$Database, [string]$Sql)
    & docker exec $ContainerName $PsqlPath -X -v ON_ERROR_STOP=1 -U $DbUser -d $Database -At -c $Sql
    if ($LASTEXITCODE -ne 0) { throw "psql failed while validating disposable database '$Database'." }
}

try {
    $running = & docker ps --format '{{.Names}}'
    if ($LASTEXITCODE -ne 0 -or $running -notcontains $ContainerName) {
        throw "PostgreSQL container '$ContainerName' is not running."
    }

    $sourceExists = Invoke-Psql -Database 'postgres' -Sql "SELECT 1 FROM pg_database WHERE datname = '$SourceDbName'"
    if ($sourceExists -notcontains '1') { throw "Source test database '$SourceDbName' does not exist." }

    $collision = Invoke-Psql -Database 'postgres' -Sql "SELECT 1 FROM pg_database WHERE datname = '$restoreDbName'"
    if ($collision -contains '1') { throw 'Generated restore database unexpectedly already exists; refusing to reuse it.' }

    & docker exec $ContainerName $PgDumpPath -U $DbUser -d $SourceDbName --no-owner --no-privileges | Set-Content -LiteralPath $backupPath -Encoding utf8
    if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed.' }
    if (!(Test-Path -LiteralPath $backupPath) -or (Get-Item -LiteralPath $backupPath).Length -lt 128) {
        throw 'pg_dump produced a missing or implausibly small artifact.'
    }
    $header = Get-Content -LiteralPath $backupPath -TotalCount 20 -Raw
    if ($header -notmatch 'PostgreSQL database dump') { throw 'Backup artifact header validation failed.' }
    $backupHash = (Get-FileHash -LiteralPath $backupPath -Algorithm SHA256).Hash

    Invoke-Psql -Database 'postgres' -Sql "CREATE DATABASE $restoreDbName"
    $createdByThisRun = $true
    Get-Content -LiteralPath $backupPath -Raw | & docker exec -i $ContainerName $PsqlPath -X -v ON_ERROR_STOP=1 -U $DbUser -d $restoreDbName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Restore into the generated disposable database failed.' }

    $sourceTables = [int](Invoke-Psql -Database $SourceDbName -Sql "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")
    $restoredTables = [int](Invoke-Psql -Database $restoreDbName -Sql "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")
    if ($sourceTables -lt 1 -or $restoredTables -ne $sourceTables) {
        throw "Restored table count mismatch (source=$sourceTables, restored=$restoredTables)."
    }
    $integrity = Invoke-Psql -Database $restoreDbName -Sql 'SELECT 1'
    if ($integrity -notcontains '1') { throw 'Restored database health query failed.' }

    Write-Output "PASS: restore verified in disposable database $restoreDbName; tables=$restoredTables; sha256=$backupHash"
}
finally {
    if ($createdByThisRun) {
        $stillExists = Invoke-Psql -Database 'postgres' -Sql "SELECT 1 FROM pg_database WHERE datname = '$restoreDbName'"
        if ($stillExists -contains '1') {
            Invoke-Psql -Database 'postgres' -Sql "DROP DATABASE $restoreDbName"
        }
    }
    if (Test-Path -LiteralPath $backupPath) { Remove-Item -LiteralPath $backupPath -Force }
}
