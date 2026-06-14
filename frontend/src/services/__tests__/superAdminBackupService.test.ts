import api from '../api';
import superAdminBackupService, { CleanupPolicy } from '../superAdminBackupService';
import { runBackupValidationFlow } from '../backupValidationFlow';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('superAdminBackupService', () => {
  const policy: CleanupPolicy = {
    olderThanDays: 30,
    keepLast: 7,
    includeWarning: false,
    includeCritical: false,
    maxDeletes: 20,
  };

  beforeEach(() => jest.clearAllMocks());

  it('exclui por ID sem enviar caminho arbitrário', async () => {
    (api.delete as jest.Mock).mockResolvedValue({ data: { id: 'backup-1', fileName: 'old.sql' } });

    await superAdminBackupService.deleteBackup('backup-1', 'Limpeza aprovada');

    expect(api.delete).toHaveBeenCalledWith('/super-admin/backups/backup-1', {
      data: { reason: 'Limpeza aprovada', confirmText: 'EXCLUIR BACKUP' },
    });
  });

  it('gera preview antes da limpeza', async () => {
    (api.post as jest.Mock).mockResolvedValue({ data: { candidatos: [], quantidade: 0 } });

    await superAdminBackupService.previewCleanup(policy);

    expect(api.post).toHaveBeenCalledWith('/super-admin/backups/cleanup/preview', policy);
  });

  it('envia confirmação extra ao incluir backups críticos', async () => {
    (api.post as jest.Mock).mockResolvedValue({ data: { deleted: [], failed: [] } });
    const criticalPolicy = { ...policy, includeCritical: true };

    await superAdminBackupService.executeCleanup(
      criticalPolicy,
      'Retenção mensal aprovada',
      'INCLUIR BACKUPS CRITICOS',
    );

    expect(api.post).toHaveBeenCalledWith('/super-admin/backups/cleanup/execute', {
      ...criticalPolicy,
      reason: 'Retenção mensal aprovada',
      confirmText: 'EXECUTAR LIMPEZA DE BACKUPS',
      confirmCriticalText: 'INCLUIR BACKUPS CRITICOS',
    });
  });

  it('validação válida mostra sucesso e atualiza records/status/events', async () => {
    const refresh = jest.fn().mockResolvedValue(undefined);
    const notify = { success: jest.fn(), warning: jest.fn(), error: jest.fn() };
    const validate = jest.fn().mockResolvedValue({
      id: 'backup-1', fileName: 'valid.sql', status: 'ok', integrityStatus: 'valid',
      statusReason: null, validationMessage: 'Backup validado com sucesso.',
      checksumSha256: 'abc', validatedAt: new Date().toISOString(), details: [],
    });

    await runBackupValidationFlow({ backupId: 'backup-1', validate, refresh, notify });

    expect(notify.success).toHaveBeenCalledWith('Backup validado com sucesso.');
    expect(notify.warning).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('validação inválida informa que a execução terminou, mas o backup está inválido', async () => {
    const refresh = jest.fn().mockResolvedValue(undefined);
    const notify = { success: jest.fn(), warning: jest.fn(), error: jest.fn() };
    const validate = jest.fn().mockResolvedValue({
      id: 'backup-2', fileName: 'invalid.sql.gz', status: 'invalid', integrityStatus: 'invalid',
      statusReason: 'Arquivo gzip inválido ou corrompido', validationMessage: 'inválido',
      checksumSha256: 'def', validatedAt: new Date().toISOString(), details: [],
    });

    await runBackupValidationFlow({ backupId: 'backup-2', validate, refresh, notify });

    expect(notify.warning).toHaveBeenCalledWith('Validação executada, mas backup inválido: Arquivo gzip inválido ou corrompido');
    expect(notify.success).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('falha HTTP mostra erro de execução e não executa refresh', async () => {
    const refresh = jest.fn().mockResolvedValue(undefined);
    const notify = { success: jest.fn(), warning: jest.fn(), error: jest.fn() };
    const validate = jest.fn().mockRejectedValue(new Error('500'));

    const result = await runBackupValidationFlow({ backupId: 'backup-3', validate, refresh, notify });

    expect(result).toBeNull();
    expect(notify.error).toHaveBeenCalledWith('Não foi possível executar a validação.');
    expect(refresh).not.toHaveBeenCalled();
  });
});
