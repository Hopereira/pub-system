import api from '../api';
import superAdminBackupService, { CleanupPolicy } from '../superAdminBackupService';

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
});
