import { PlanService } from '../plan.service';
import { ALL_FEATURES, isTenantBackupPolicyConfigured } from '../entities/plan.entity';
import { FeatureGuard } from '../../../common/tenant/guards/feature.guard';

const makePlanRepository = () => ({
  count: jest.fn(),
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn((data) => ({ ...data })),
  save: jest.fn(async (data) => data),
});

describe('PlanService — fonte unica de plans e cache', () => {
  it('bloqueia entitlement de backup por plano enquanto qualquer valor estiver sem configurar', () => {
    expect(isTenantBackupPolicyConfigured(undefined)).toBe(false);
    expect(isTenantBackupPolicyConfigured({ frequencyHours: null, retentionDays: null, storageLimitGB: null, recoveryPointLimit: null, exportEnabled: null, restoreRequestEnabled: null })).toBe(false);
    expect(isTenantBackupPolicyConfigured({ frequencyHours: 24, retentionDays: 30, storageLimitGB: 5, recoveryPointLimit: 10, exportEnabled: true, restoreRequestEnabled: false })).toBe(true);
    expect(isTenantBackupPolicyConfigured({ frequencyHours: 360, retentionDays: 30, storageLimitGB: 1, recoveryPointLimit: 2, exportEnabled: false, restoreRequestEnabled: true })).toBe(true);
    expect(isTenantBackupPolicyConfigured({ frequencyHours: 360, retentionDays: 30, storageLimitGB: 1, recoveryPointLimit: 3, exportEnabled: false, restoreRequestEnabled: true })).toBe(true);
    expect(isTenantBackupPolicyConfigured({ frequencyHours: 721, retentionDays: 30, storageLimitGB: 1, recoveryPointLimit: 2, exportEnabled: false, restoreRequestEnabled: true })).toBe(false);
    expect(isTenantBackupPolicyConfigured({ frequencyHours: 0, retentionDays: 30, storageLimitGB: 1, recoveryPointLimit: 2, exportEnabled: false, restoreRequestEnabled: true })).toBe(false);
    expect(isTenantBackupPolicyConfigured({ frequencyHours: 360, retentionDays: 30, storageLimitGB: 1, recoveryPointLimit: 2, exportEnabled: false, restoreRequestEnabled: true })).toBe(true);
    expect(isTenantBackupPolicyConfigured({ frequencyHours: 168, retentionDays: 30, storageLimitGB: 2, recoveryPointLimit: 5, exportEnabled: true, restoreRequestEnabled: true })).toBe(true);
    expect(isTenantBackupPolicyConfigured({ frequencyHours: 24, retentionDays: 30, storageLimitGB: 5, recoveryPointLimit: 30, exportEnabled: true, restoreRequestEnabled: true })).toBe(true);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('syncDefaultPlans nao deve re-adicionar feature removida quando plans ja tem dados', async () => {
    const repo = makePlanRepository();
    repo.count.mockResolvedValue(1);
    const service = new PlanService(repo as any);

    await (service as any).syncDefaultPlans();

    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.findOne).not.toHaveBeenCalled();
  });

  it('syncDefaultPlans deve criar planos padrao quando tabela plans esta vazia', async () => {
    const repo = makePlanRepository();
    repo.count.mockResolvedValue(0);
    const service = new PlanService(repo as any);

    await (service as any).syncDefaultPlans();

    expect(repo.save).toHaveBeenCalledTimes(4);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ code: 'FREE', priceMonthly: 0, priceYearly: 0 }));
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ code: 'BASIC', priceMonthly: 59, priceYearly: 599 }));
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ code: 'PRO', priceMonthly: 129, priceYearly: 1299 }));
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ code: 'ENTERPRISE', priceMonthly: 399, priceYearly: 3999 }));
  });

  it('PATCH /plans/:id deve invalidar cache de features', async () => {
    const repo = makePlanRepository();
    repo.findOne.mockResolvedValue({
      id: 'plan-1',
      code: 'PRO',
      name: 'Pro',
      features: ['analytics'],
    });
    const invalidateSpy = jest.spyOn(FeatureGuard, 'invalidateCache').mockImplementation();
    const service = new PlanService(repo as any);

    await service.update('plan-1', { features: [] } as any);

    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ features: [] }));
    expect(invalidateSpy).toHaveBeenCalledWith();
  });

  it('mantem backup_export como chave dinamica com label de exportacao manual', () => {
    const feature = ALL_FEATURES.find((item) => item.key === 'backup_export');

    expect(feature).toMatchObject({
      key: 'backup_export',
      label: 'Exportação manual de dados JSON',
    });
    expect(feature?.description).toContain('sem restauração automática');
    expect(feature?.description).toContain('backup de arquivos');
  });
});
