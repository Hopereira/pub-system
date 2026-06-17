import * as fs from 'fs';
import * as path from 'path';
import { BackupMonitorController } from '../backup-monitor.controller';

describe('BackupMonitorController validation HTTP contract', () => {
  it('keeps POST validate explicitly returning HTTP 201', () => {
    const source = fs.readFileSync(
      path.join(__dirname, '..', 'backup-monitor.controller.ts'),
      'utf8',
    );

    expect(source).toMatch(
      /@Post\('super-admin\/backups\/records\/:id\/validate'\)\s+@HttpCode\(HttpStatus\.CREATED\)/,
    );
  });

  it('creates a non-critical inventory incident when scan only finds missing historical records', async () => {
    const backupService = {
      scanBackupDirectory: jest.fn().mockResolvedValue({
        scanned: 1,
        created: 0,
        updated: 1,
        missing: 1,
        skipped: 0,
        status: 'warning',
        reason: 'inventory_inconsistent',
        currentHealthStatus: 'ok',
        missingRecords: [{ id: 'old-rec', fileName: 'old.sql', previousStatus: 'ok' }],
        latestBackupFileName: 'latest.sql',
        latestBackupStatus: 'ok',
        restoreTestStatus: 'passed',
      }),
    };
    const auditService = { log: jest.fn().mockResolvedValue(undefined) };
    const incidentsService = { autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined) };
    const alertService = { alert: jest.fn().mockResolvedValue(undefined) };
    const controller = new BackupMonitorController(
      backupService as any,
      {} as any,
      auditService as any,
      incidentsService as any,
      alertService as any,
    );

    await controller.scan(
      { cargo: 'SUPER_ADMIN', id: 'sa-1', email: 'sa@example.com' },
      { ip: '127.0.0.1', headers: {} },
    );

    expect(incidentsService.autoCreateOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Inventário de backups inconsistente',
      source: 'backup_inventory',
      severity: 'medium',
      description: expect.stringContaining('capacidade atual de restauração não foi afetada'),
    }));
    expect(incidentsService.autoCreateOrUpdate).not.toHaveBeenCalledWith(expect.objectContaining({
      severity: 'critical',
    }));
    expect(alertService.alert).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'warning',
      title: 'Inventário de backups inconsistente',
      source: 'backup_inventory',
    }));
  });

  it('keeps creating a critical incident when scan reports real backup health risk', async () => {
    const backupService = {
      scanBackupDirectory: jest.fn().mockResolvedValue({
        scanned: 1,
        created: 0,
        updated: 1,
        missing: 0,
        skipped: 0,
        status: 'critical',
        reason: 'latest_backup_invalid',
        currentHealthStatus: 'critical',
        missingRecords: [],
        latestBackupFileName: 'latest.sql',
        latestBackupStatus: 'invalid',
        restoreTestStatus: 'passed',
      }),
    };
    const auditService = { log: jest.fn().mockResolvedValue(undefined) };
    const incidentsService = { autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined) };
    const alertService = { alert: jest.fn().mockResolvedValue(undefined) };
    const controller = new BackupMonitorController(
      backupService as any,
      {} as any,
      auditService as any,
      incidentsService as any,
      alertService as any,
    );

    await controller.scan(
      { cargo: 'SUPER_ADMIN', id: 'sa-1', email: 'sa@example.com' },
      { ip: '127.0.0.1', headers: {} },
    );

    expect(incidentsService.autoCreateOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Backup monitor detectou estado crítico',
      severity: 'critical',
      description: 'Scan de backups terminou com status critical',
    }));
    expect(alertService.alert).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'critical',
    }));
  });
});
