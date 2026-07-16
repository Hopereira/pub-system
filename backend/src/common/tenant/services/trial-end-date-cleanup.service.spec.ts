import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditLog } from '../../../modulos/audit/entities/audit-log.entity';
import { LifecycleType, Tenant, TenantPlano, TenantStatus } from '../entities/tenant.entity';
import {
  TRIAL_END_DATE_CLEANUP_CONFIRMATION,
  TrialEndDateCleanupService,
} from './trial-end-date-cleanup.service';

const endDate = new Date('2026-07-01T12:00:00.000Z');

function tenant(overrides: Partial<Tenant> = {}): Tenant {
  return Object.assign(new Tenant(), {
    id: '550e8400-e29b-41d4-a716-446655440001',
    slug: 'historical-residue',
    status: TenantStatus.INATIVO,
    plano: TenantPlano.PRO,
    lifecycleType: LifecycleType.NORMAL,
    billingEnabled: true,
    trialEndsAt: endDate,
    createdAt: new Date('2026-01-01T12:00:00.000Z'),
    ...overrides,
  });
}

function queryBuilder(items: Tenant[]) {
  return {
    setLock: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(items),
  };
}

describe('TrialEndDateCleanupService', () => {
  let service: TrialEndDateCleanupService;
  let tenantRepository: any;
  let dataSource: { transaction: jest.Mock };
  let lockedCandidates: Tenant[];
  let update: jest.Mock;
  let auditSave: jest.Mock;
  let auditCreate: jest.Mock;
  let lockedQueryBuilder: ReturnType<typeof queryBuilder>;

  beforeEach(() => {
    tenantRepository = { find: jest.fn(), count: jest.fn() };
    lockedCandidates = [tenant()];
    update = jest.fn().mockResolvedValue({ affected: 1 });
    auditSave = jest.fn().mockResolvedValue({ id: 'audit-1' });
    auditCreate = jest.fn().mockImplementation((value) => value);
    lockedQueryBuilder = queryBuilder(lockedCandidates);

    dataSource = {
      transaction: jest.fn(async (work) =>
        work({
          getRepository: (entity: unknown) => {
            if (entity === Tenant) {
              return { createQueryBuilder: () => lockedQueryBuilder, update };
            }
            if (entity === AuditLog) return { create: auditCreate, save: auditSave };
            throw new Error('Unexpected repository');
          },
        }),
      ),
    };

    service = new TrialEndDateCleanupService(tenantRepository, dataSource as unknown as DataSource);
  });

  it('preview lista somente nao-TRIAL com data e nunca escreve', async () => {
    tenantRepository.find.mockResolvedValue([tenant(), tenant({ id: '2', slug: 'demo', lifecycleType: LifecycleType.DEMO_INTERNAL })]);
    tenantRepository.count.mockResolvedValue(2);

    const result = await service.preview();

    expect(result).toMatchObject({ mode: 'dry-run', candidateCount: 2, excludedTrialCount: 2, shouldEnforce: false });
    expect(result.candidates[0]).toEqual(expect.objectContaining({ tenantSlug: 'historical-residue', trialEndsAt: endDate }));
    expect(result.candidates[0]).not.toHaveProperty('nome');
    expect(tenantRepository.find).toHaveBeenCalledWith(expect.objectContaining({ where: expect.any(Object) }));
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('bloqueia confirmacao ausente ou invalida antes de abrir transacao', async () => {
    await expect(service.execute({ expectedCandidateCount: 1 }, { id: 'sa-1' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.execute({ confirmation: 'wrong', expectedCandidateCount: 1 }, { id: 'sa-1' })).rejects.toBeInstanceOf(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('bloqueia expectedCandidateCount invalido antes de abrir transacao', async () => {
    await expect(service.execute({ confirmation: TRIAL_END_DATE_CLEANUP_CONFIRMATION, expectedCandidateCount: 1.5 }, { id: 'sa-1' })).rejects.toBeInstanceOf(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('bloqueia divergencia de candidatos sem escrita', async () => {
    await expect(service.execute({ confirmation: TRIAL_END_DATE_CLEANUP_CONFIRMATION, expectedCandidateCount: 2 }, { id: 'sa-1' })).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
    expect(auditSave).not.toHaveBeenCalled();
  });

  it('limpa somente trialEndsAt, preserva os demais campos e audita o snapshot', async () => {
    const result = await service.execute({ confirmation: TRIAL_END_DATE_CLEANUP_CONFIRMATION, expectedCandidateCount: 1 }, { id: 'sa-1' });

    expect(result).toMatchObject({ mode: 'executed', updatedCount: 1, shouldEnforce: false, alreadyClean: false });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ id: lockedCandidates[0].id }),
      { trialEndsAt: null },
    );
    expect(auditSave).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: lockedCandidates[0].id,
      actorId: 'sa-1',
      source: 'TrialEndDateCleanup',
      oldData: expect.objectContaining({ previousStatus: TenantStatus.INATIVO, previousTrialEndsAt: endDate }),
      newData: expect.objectContaining({ newTrialEndsAt: null, trialEndDateCleared: true, operationId: expect.any(String) }),
    }));
  });

  it('exclui TRIAL no lock e na condicao atomica de update', async () => {
    await service.execute({ confirmation: TRIAL_END_DATE_CLEANUP_CONFIRMATION, expectedCandidateCount: 1 }, { id: 'sa-1' });

    expect(lockedQueryBuilder.where).toHaveBeenCalledWith(
      'tenant.status <> :trialStatus',
      { trialStatus: TenantStatus.TRIAL },
    );
    expect(lockedQueryBuilder.andWhere).toHaveBeenCalledWith('tenant.trialEndsAt IS NOT NULL');
    expect(update.mock.calls[0][0]).toEqual(expect.objectContaining({ status: expect.anything(), trialEndsAt: expect.anything() }));
  });

  it('retorna alreadyClean e nao duplica auditoria quando nao ha candidatos', async () => {
    lockedQueryBuilder.getMany.mockResolvedValueOnce([]);
    const result = await service.execute({ confirmation: TRIAL_END_DATE_CLEANUP_CONFIRMATION, expectedCandidateCount: 1 }, { id: 'sa-1' });

    expect(result).toMatchObject({ alreadyClean: true, updatedCount: 0, operationId: null });
    expect(update).not.toHaveBeenCalled();
    expect(auditSave).not.toHaveBeenCalled();
  });

  it('propaga falha de auditoria para o rollback transacional', async () => {
    auditSave.mockRejectedValueOnce(new Error('audit unavailable'));
    await expect(service.execute({ confirmation: TRIAL_END_DATE_CLEANUP_CONFIRMATION, expectedCandidateCount: 1 }, { id: 'sa-1' })).rejects.toThrow('audit unavailable');
  });
});
