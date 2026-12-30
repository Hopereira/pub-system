import * as fs from 'fs';
import * as path from 'path';

describe('disposable backup restore validation script', () => {
  const scriptPath = path.resolve(__dirname, '../../../../scripts/test-backup-restore.ps1');
  const script = fs.readFileSync(scriptPath, 'utf8');

  it('requires a disposable test source and creates a unique disposable restore database', () => {
    expect(script).toContain("[ValidatePattern('^[A-Za-z0-9_-]+_test$')]");
    expect(script).toContain('Refusing backup validation: source database must be a disposable *_test database.');
    expect(script).toContain("[ValidatePattern('(?i)(test|ci|restore|synthetic)')]");
    expect(script).toContain('pubsystem_restore_${token}_test');
    expect(script).toContain("CREATE DATABASE $restoreDbName");
  });

  it('checks dump, restore exit codes and restored schema before reporting PASS', () => {
    expect(script).toContain("if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed.' }");
    expect(script).toContain("if ($LASTEXITCODE -ne 0) { throw 'Restore into the generated disposable database failed.' }");
    expect(script).toContain('if ($sourceTables -lt 1 -or $restoredTables -ne $sourceTables)');
    expect(script).toContain('PASS: restore verified in disposable database');
    expect(script).not.toContain('$LASTEXITCODE -eq 0 -or $true');
  });

  it('only drops the generated disposable database and always removes its temporary dump', () => {
    expect(script).toContain('if ($createdByThisRun)');
    expect(script).toContain('DROP DATABASE $restoreDbName');
    expect(script).toContain('Remove-Item -LiteralPath $backupPath -Force');
    expect(script).not.toMatch(/DROP DATABASE[^\n]*\$SourceDbName/i);
    expect(script).not.toMatch(/pg_terminate_backend/i);
  });
});
