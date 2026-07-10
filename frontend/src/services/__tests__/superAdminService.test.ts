import api from '../api';
import superAdminService from '../superAdminService';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('superAdminService hard delete authorization', () => {
  beforeEach(() => jest.clearAllMocks());

  it('consulta eligibility no endpoint de autorização de hard delete', async () => {
    const response = {
      canRequestAuthorization: true,
      canExecuteHardDelete: false,
      reasons: ['HARD_DELETE_AUTHORIZATION_REQUIRED'],
      deletionReport: null,
      storageReport: null,
      backupStatus: { status: 'unknown', message: 'Backup não integrado neste fluxo' },
      activeAuthorization: null,
    };
    (api.get as jest.Mock).mockResolvedValue({ data: response });

    await expect(superAdminService.getHardDeleteEligibility('tenant-1')).resolves.toEqual(response);

    expect(api.get).toHaveBeenCalledWith('/super-admin/tenants/tenant-1/hard-delete/eligibility');
  });

  it('envia confirmação forte para criar autorização temporária', async () => {
    (api.post as jest.Mock).mockResolvedValue({ data: { activeAuthorization: { id: 'auth-1' } } });

    await superAdminService.authorizeHardDelete('tenant-1', {
      reason: 'Janela operacional aprovada',
      confirmationToken: 'tenant-slug',
      confirmText: 'AUTORIZAR HARD DELETE',
      expiresInMinutes: 15,
    });

    expect(api.post).toHaveBeenCalledWith('/super-admin/tenants/tenant-1/hard-delete/authorize', {
      reason: 'Janela operacional aprovada',
      confirmationToken: 'tenant-slug',
      confirmText: 'AUTORIZAR HARD DELETE',
      expiresInMinutes: 15,
    });
  });

  it('revoga autorização ativa sem chamar o DELETE final', async () => {
    (api.post as jest.Mock).mockResolvedValue({ data: { activeAuthorization: null } });

    await superAdminService.revokeHardDeleteAuthorization('tenant-1', {
      reason: 'Janela cancelada',
    });

    expect(api.post).toHaveBeenCalledWith('/super-admin/tenants/tenant-1/hard-delete/revoke', {
      reason: 'Janela cancelada',
    });
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('executa hard delete sem permitir retry automático do axios-retry', async () => {
    (api.delete as jest.Mock).mockRejectedValue(new Error('backend 500'));

    await expect(
      superAdminService.hardDeleteTenant(
        'tenant-1',
        'tenant-slug',
        'EXCLUIR DEFINITIVAMENTE',
        'Motivo operacional detalhado',
      ),
    ).rejects.toThrow('backend 500');

    expect(api.delete).toHaveBeenCalledTimes(1);
    expect(api.delete).toHaveBeenCalledWith('/super-admin/tenants/tenant-1/hard', {
      data: {
        confirmationToken: 'tenant-slug',
        confirmText: 'EXCLUIR DEFINITIVAMENTE',
        reason: 'Motivo operacional detalhado',
      },
      'axios-retry': { retries: 0 },
    });
  });
});
