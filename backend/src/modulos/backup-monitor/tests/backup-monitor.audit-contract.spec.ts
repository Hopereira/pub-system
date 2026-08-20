import { BackupMonitorController } from '../backup-monitor.controller';
import { AuditAction } from '../../audit/entities/audit-log.entity';

const user = { cargo: 'SUPER_ADMIN', id: 'super-admin-id', email: 'sa@example.com' };
const request = { ip: '127.0.0.1', headers: {} };

function makeController() {
  const backupService = {
    createBackup: jest.fn().mockResolvedValue({ fileName: 'backup.sql.gz' }),
    scanBackupDirectory: jest.fn().mockResolvedValue({
      scanned: 1,
      created: 0,
      updated: 1,
      missing: 0,
      skipped: 0,
      status: 'ok',
      currentHealthStatus: 'ok',
      missingRecords: [],
      latestBackupFileName: 'backup.sql.gz',
      latestBackupStatus: 'ok',
      restoreTestStatus: 'passed',
    }),
    previewCleanup: jest.fn().mockResolvedValue({ quantidade: 0, espacoLiberavelBytes: 0 }),
    executeCleanup: jest.fn().mockResolvedValue({ deleted: [], failed: [] }),
    deleteBackup: jest.fn().mockResolvedValue({ fileName: 'backup.sql.gz' }),
    getBackupRecord: jest.fn().mockResolvedValue({ fileName: 'backup.sql.gz' }),
    validateBackupFile: jest.fn().mockResolvedValue({ integrityStatus: 'valid' }),
  };
  const restoreTestService = {
    runRestoreTest: jest.fn()
      .mockResolvedValueOnce({ status: 'passed', durationMs: 10 })
      .mockResolvedValueOnce({ status: 'failed', durationMs: 10, safeErrorMessage: 'safe failure' }),
  };
  const auditService = { log: jest.fn().mockResolvedValue(undefined) };
  const incidentsService = { autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined) };
  const alertService = { alert: jest.fn().mockResolvedValue(undefined) };

  return {
    controller: new BackupMonitorController(
      backupService as any,
      restoreTestService as any,
      auditService as any,
      incidentsService as any,
      alertService as any,
    ),
    backupService,
    restoreTestService,
    auditService,
  };
}

describe('BackupMonitorController global audit entity contract', () => {
  it('omits entityId for all global Backup Monitor actions', async () => {
    const { controller, auditService } = makeController();

    await controller.createBackup(user);
    await controller.scan(user, request);
    await controller.previewCleanup(user, {
      olderThanDays: 30,
      keepLast: 3,
      includeWarning: false,
      includeCritical: false,
      maxDeletes: 20,
    }, request);
    await controller.executeCleanup(user, {
      olderThanDays: 30,
      keepLast: 3,
      includeWarning: false,
      includeCritical: false,
      maxDeletes: 20,
      confirmText: 'EXECUTAR LIMPEZA DE BACKUPS',
      reason: 'test',
    }, request);
    await controller.runRestoreTest(user);
    await controller.runRestoreTest(user);
    await Promise.resolve();

    const globalActions = auditService.log.mock.calls
      .map(([payload]) => payload)
      .filter((payload) => [
        AuditAction.BACKUP_CREATED,
        AuditAction.BACKUP_SCAN_REQUESTED,
        AuditAction.BACKUP_SCAN_COMPLETED,
        AuditAction.BACKUP_CLEANUP_PREVIEW,
        AuditAction.BACKUP_CLEANUP_EXECUTED,
        AuditAction.BACKUP_RESTORE_TEST_STARTED,
        AuditAction.BACKUP_RESTORE_TEST_PASSED,
        AuditAction.BACKUP_RESTORE_TEST_FAILED,
      ].includes(payload.action));

    expect(globalActions.map((payload) => payload.action)).toEqual(expect.arrayContaining([
      AuditAction.BACKUP_CREATED,
      AuditAction.BACKUP_SCAN_REQUESTED,
      AuditAction.BACKUP_SCAN_COMPLETED,
      AuditAction.BACKUP_CLEANUP_PREVIEW,
      AuditAction.BACKUP_CLEANUP_EXECUTED,
      AuditAction.BACKUP_RESTORE_TEST_STARTED,
      AuditAction.BACKUP_RESTORE_TEST_PASSED,
      AuditAction.BACKUP_RESTORE_TEST_FAILED,
    ]));
    expect(new Set(globalActions.map((payload) => payload.action)).size).toBe(8);
    globalActions.forEach((payload) => expect(payload).not.toHaveProperty('entityId'));
  });

  it('preserves the real BackupRecord UUID for entity-specific audit actions', async () => {
    const { controller, auditService } = makeController();
    const recordId = '7f5c2a4d-79c5-45d8-9f4d-8cc9a5fa48db';

    await controller.validateRecord(user, recordId);
    await controller.deleteBackup(user, recordId, {
      confirmText: 'EXCLUIR BACKUP',
      reason: 'test',
    }, request);

    const recordAudits = auditService.log.mock.calls
      .map(([payload]) => payload)
      .filter((payload) => [
        AuditAction.BACKUP_FILE_VALIDATED,
        AuditAction.BACKUP_DELETE_REQUESTED,
        AuditAction.BACKUP_DELETED,
      ].includes(payload.action));

    expect(recordAudits).toHaveLength(3);
    recordAudits.forEach((payload) => expect(payload.entityId).toBe(recordId));
  });
});
