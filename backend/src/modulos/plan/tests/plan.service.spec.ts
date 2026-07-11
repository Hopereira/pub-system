import { PlanService } from '../plan.service';
import { ALL_FEATURES } from '../entities/plan.entity';
import { FeatureGuard } from '../../../common/tenant/guards/feature.guard';

const makePlanRepository = () => ({
  count: jest.fn(),
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn((data) => ({ ...data })),
  save: jest.fn(async (data) => data),
});

describe('PlanService — fonte unica de plans e cache', () => {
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
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ code: 'FREE' }));
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ code: 'BASIC' }));
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ code: 'PRO' }));
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ code: 'ENTERPRISE' }));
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
