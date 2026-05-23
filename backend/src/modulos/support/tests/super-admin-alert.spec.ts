import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SuperAdminAlertService, SuperAdminAlertType } from '../super-admin-alert.service';
import { SuperAdminNotification } from '../entities/super-admin-notification.entity';

const mockRepo = () => ({
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
});

describe('SuperAdminAlertService', () => {
  let service: SuperAdminAlertService;
  let repo: jest.Mocked<Repository<SuperAdminNotification>>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SuperAdminAlertService,
        { provide: getRepositoryToken(SuperAdminNotification), useFactory: mockRepo },
      ],
    }).compile();

    service = module.get(SuperAdminAlertService);
    repo = module.get(getRepositoryToken(SuperAdminNotification));
  });

  afterEach(() => jest.clearAllMocks());

  // ─── 1. Criação básica ────────────────────────────────────────────────────

  it('deve criar alerta crítico quando não existe duplicado', async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockReturnValue({ id: 'n1' } as any);
    repo.save.mockResolvedValue({ id: 'n1' } as any);

    await service.alert({
      type: SuperAdminAlertType.BACKUP_FAILED,
      severity: 'critical',
      title: 'Falha no backup detectada',
      message: 'Nenhum arquivo de backup encontrado.',
      source: 'backup_monitor',
    });

    expect(repo.save).toHaveBeenCalledTimes(1);
    const created = repo.create.mock.calls[0][0] as any;
    expect(created.type).toBe('backup_failed');
    expect(created.severity).toBe('critical');
    expect(created.actionRoute).toBe('/super-admin/backups');
  });

  // ─── 2. Deduplicação ──────────────────────────────────────────────────────

  it('deve deduplicar alerta do mesmo tipo+tenant na janela de tempo', async () => {
    repo.findOne.mockResolvedValue({ id: 'existing' } as any);

    await service.alert({
      type: SuperAdminAlertType.BACKUP_FAILED,
      severity: 'critical',
      title: 'Falha no backup detectada',
      source: 'backup_monitor',
    });

    expect(repo.save).not.toHaveBeenCalled();
  });

  it('deve criar novo alerta após janela de dedup expirar (findOne retorna null)', async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockReturnValue({ id: 'n2' } as any);
    repo.save.mockResolvedValue({ id: 'n2' } as any);

    await service.alert({
      type: SuperAdminAlertType.RESTORE_TEST_FAILED,
      severity: 'critical',
      title: 'Restore test falhou',
      source: 'backup_restore_test',
    });

    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  // ─── 3. Sem PII ───────────────────────────────────────────────────────────

  it('não deve incluir stack trace ou tokens na mensagem', async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockReturnValue({ id: 'n3' } as any);
    repo.save.mockResolvedValue({ id: 'n3' } as any);

    await service.alert({
      type: SuperAdminAlertType.BACKUP_FAILED,
      severity: 'critical',
      title: 'Falha no backup detectada',
      message: 'Verificar página de backups.',
      source: 'backup_monitor',
    });

    const created = repo.create.mock.calls[0][0] as any;
    expect(created.message).not.toContain('password');
    expect(created.message).not.toContain('token');
    expect(created.message).not.toContain('Error:');
    expect(created.message).not.toContain('at Object');
  });

  // ─── 4. ActionRoute automático ────────────────────────────────────────────

  it('deve atribuir actionRoute correto para backup_failed', async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockReturnValue({ id: 'n4' } as any);
    repo.save.mockResolvedValue({ id: 'n4' } as any);

    await service.alert({
      type: SuperAdminAlertType.BACKUP_FAILED,
      severity: 'critical',
      title: 'Falha no backup',
      source: 'backup_monitor',
    });

    const created = repo.create.mock.calls[0][0] as any;
    expect(created.actionRoute).toBe('/super-admin/backups');
  });

  it('deve atribuir actionRoute correto para trial_suspended', async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockReturnValue({ id: 'n5' } as any);
    repo.save.mockResolvedValue({ id: 'n5' } as any);

    await service.alert({
      type: SuperAdminAlertType.TRIAL_SUSPENDED,
      severity: 'warning',
      title: 'Trial suspenso',
      source: 'trial_lifecycle',
      tenantId: 'tenant-abc',
    });

    const created = repo.create.mock.calls[0][0] as any;
    expect(created.actionRoute).toBe('/super-admin/tenants');
    expect(created.tenantId).toBe('tenant-abc');
  });

  it('deve atribuir actionRoute correto para client_errors_spike', async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockReturnValue({ id: 'n6' } as any);
    repo.save.mockResolvedValue({ id: 'n6' } as any);

    await service.alert({
      type: SuperAdminAlertType.CLIENT_ERRORS_SPIKE,
      severity: 'warning',
      title: 'Spike de erros',
      source: 'client_errors',
    });

    const created = repo.create.mock.calls[0][0] as any;
    expect(created.actionRoute).toBe('/super-admin/erros');
  });

  // ─── 5. Best-effort — não quebra em erro ─────────────────────────────────

  it('não deve lançar exceção se o repositório falhar', async () => {
    repo.findOne.mockRejectedValue(new Error('DB down'));

    await expect(
      service.alert({
        type: SuperAdminAlertType.BACKUP_FAILED,
        severity: 'critical',
        title: 'Falha no backup',
        source: 'backup_monitor',
      }),
    ).resolves.not.toThrow();
  });

  // ─── 6. Alertas desabilitados por env ─────────────────────────────────────

  it('deve ignorar alerta quando SUPER_ADMIN_ALERTS_ENABLED=false', async () => {
    process.env.SUPER_ADMIN_ALERTS_ENABLED = 'false';

    await service.alert({
      type: SuperAdminAlertType.BACKUP_FAILED,
      severity: 'critical',
      title: 'Falha no backup',
      source: 'backup_monitor',
    });

    expect(repo.findOne).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();

    delete process.env.SUPER_ADMIN_ALERTS_ENABLED;
  });

  // ─── 7. Tipos de alerta cobertos ─────────────────────────────────────────

  it.each([
    SuperAdminAlertType.BACKUP_RECOVERED,
    SuperAdminAlertType.RESTORE_TEST_RECOVERED,
    SuperAdminAlertType.SLA_BREACHED,
    SuperAdminAlertType.TRIAL_EXPIRING_NO_ACTIVITY,
    SuperAdminAlertType.LEAD_STALE,
  ])('deve criar alerta para tipo %s sem erro', async (type) => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockReturnValue({ id: `n-${type}` } as any);
    repo.save.mockResolvedValue({ id: `n-${type}` } as any);

    await service.alert({
      type,
      severity: 'info',
      title: `Alerta ${type}`,
      source: 'test',
    });

    expect(repo.save).toHaveBeenCalledTimes(1);
    jest.clearAllMocks();
  });

  // ─── 8. Título truncado a 255 ────────────────────────────────────────────

  it('deve truncar título longo a 255 caracteres', async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockReturnValue({ id: 'n7' } as any);
    repo.save.mockResolvedValue({ id: 'n7' } as any);

    const longTitle = 'A'.repeat(300);
    await service.alert({
      type: SuperAdminAlertType.BACKUP_FAILED,
      severity: 'critical',
      title: longTitle,
      source: 'backup_monitor',
    });

    const created = repo.create.mock.calls[0][0] as any;
    expect(created.title.length).toBe(255);
  });

  // ─── 9. Mensagem truncada a 1000 ─────────────────────────────────────────

  it('deve truncar mensagem longa a 1000 caracteres', async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockReturnValue({ id: 'n8' } as any);
    repo.save.mockResolvedValue({ id: 'n8' } as any);

    const longMsg = 'B'.repeat(1200);
    await service.alert({
      type: SuperAdminAlertType.BACKUP_FAILED,
      severity: 'critical',
      title: 'Falha',
      message: longMsg,
      source: 'backup_monitor',
    });

    const created = repo.create.mock.calls[0][0] as any;
    expect(created.message.length).toBe(1000);
  });

  // ─── 10. actionRoute customizado sobrescreve default ─────────────────────

  it('deve usar actionRoute customizado quando fornecido', async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockReturnValue({ id: 'n9' } as any);
    repo.save.mockResolvedValue({ id: 'n9' } as any);

    await service.alert({
      type: SuperAdminAlertType.BACKUP_FAILED,
      severity: 'critical',
      title: 'Falha no backup',
      source: 'backup_monitor',
      actionRoute: '/super-admin/tenants/abc-123',
    });

    const created = repo.create.mock.calls[0][0] as any;
    expect(created.actionRoute).toBe('/super-admin/tenants/abc-123');
  });
});
