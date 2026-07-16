import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditLog } from '../../../modulos/audit/entities/audit-log.entity';
import { TenantTimelineEvent } from '../../../modulos/tenant-timeline/entities/tenant-timeline-event.entity';
import { LifecycleType, Tenant, TenantPlano, TenantStatus } from '../entities/tenant.entity';
import {
  DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION,
  DemoTrialStatusRepairService,
} from './demo-trial-status-repair.service';

function tenant(overrides: Partial<Tenant> = {}): Tenant {
  return Object.assign(new Tenant(), {
    id: '550e8400-e29b-41d4-a716-446655440001',
    slug: 'demo-historical',
    status: TenantStatus.TRIAL,
    lifecycleType: LifecycleType.DEMO_INTERNAL,
    plano: TenantPlano.PRO,
    billingEnabled: false,
    scheduledDeletionAt: new Date('2026-08-01T12:00:00.000Z'),
    trialEndsAt: new Date('2026-06-01T12:00:00.000Z'),
    createdAt: new Date('2026-01-01T12:00:00.000Z'),
    ...overrides,
  });
}

function queryBuilder(items: Tenant[]) {
  return {
    setLock: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(), addOrderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(items),
  };
}

describe('DemoTrialStatusRepairService', () => {
  let service: DemoTrialStatusRepairService;
  let tenants: any;
  let dataSource: { transaction: jest.Mock };
  let lockedBuilder: ReturnType<typeof queryBuilder>;
  let update: jest.Mock;
  let auditSave: jest.Mock;
  let timelineSave: jest.Mock;

  beforeEach(() => {
    tenants = { find: jest.fn() };
    update = jest.fn().mockResolvedValue({ affected: 1 });
    auditSave = jest.fn().mockResolvedValue({ id: 'audit' });
    timelineSave = jest.fn().mockResolvedValue({ id: 'timeline' });
    lockedBuilder = queryBuilder([tenant()]);
    dataSource = {
      transaction: jest.fn(async (work) => work({
        getRepository: (entity: unknown) => {
          if (entity === Tenant) return { createQueryBuilder: () => lockedBuilder, update };
          if (entity === AuditLog) return { create: jest.fn((value) => value), save: auditSave };
          if (entity === TenantTimelineEvent) return { create: jest.fn((value) => value), save: timelineSave };
          throw new Error('Unexpected repository');
        },
      })),
    };
    service = new DemoTrialStatusRepairService(tenants, dataSource as unknown as DataSource);
  });

  it('preview inclui somente DEMO_INTERNAL + TRIAL e nao escreve', async () => {
    tenants.find.mockResolvedValue([tenant(), tenant({ id: '2', trialEndsAt: null })]);
    const result = await service.preview();

    expect(result).toMatchObject({ mode: 'dry-run', candidateCount: 2, shouldEnforce: false });
    expect(result.candidates[0]).toMatchObject({ lifecycleType: LifecycleType.DEMO_INTERNAL, status: TenantStatus.TRIAL });
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('usa o predicado estrutural DEMO_INTERNAL + TRIAL, excluindo trials NORMAL', async () => {
    await service.execute({ confirmation: DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION, expectedCandidateCount: 1 }, { id: 'sa-1' });

    expect(lockedBuilder.where).toHaveBeenCalledWith('tenant.lifecycleType = :lifecycleType', { lifecycleType: LifecycleType.DEMO_INTERNAL });
    expect(lockedBuilder.andWhere).toHaveBeenCalledWith('tenant.status = :trialStatus', { trialStatus: TenantStatus.TRIAL });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ lifecycleType: LifecycleType.DEMO_INTERNAL, status: TenantStatus.TRIAL }),
      { status: TenantStatus.ATIVO, trialEndsAt: null },
    );
  });

  it('altera somente status e trialEndsAt, preservando lifecycle, plano, billing e exclusao agendada', async () => {
    const original = (await lockedBuilder.getMany())[0];
    await service.execute({ confirmation: DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION, expectedCandidateCount: 1 }, { id: 'sa-1' });

    expect(original.lifecycleType).toBe(LifecycleType.DEMO_INTERNAL);
    expect(original.plano).toBe(TenantPlano.PRO);
    expect(original.billingEnabled).toBe(false);
    expect(original.scheduledDeletionAt).toEqual(new Date('2026-08-01T12:00:00.000Z'));
    expect(update).toHaveBeenCalledWith(
      expect.any(Object),
      { status: TenantStatus.ATIVO, trialEndsAt: null },
    );
    expect(auditSave).toHaveBeenCalledWith(expect.objectContaining({
      source: 'DemoTrialStatusHistoricalRepair',
      oldData: expect.objectContaining({ previousStatus: TenantStatus.TRIAL, previousTrialEndsAt: expect.any(Date) }),
      newData: expect.objectContaining({ newStatus: TenantStatus.ATIVO, newTrialEndsAt: null, operationId: expect.any(String) }),
    }));
    expect(timelineSave).toHaveBeenCalledWith(expect.objectContaining({ source: 'DemoTrialStatusHistoricalRepair', actorEmail: null }));
  });

  it('bloqueia confirmacao invalida e divergencia de contagem sem escrita', async () => {
    await expect(service.execute({ expectedCandidateCount: 1 }, { id: 'sa-1' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.execute({ confirmation: DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION, expectedCandidateCount: 2 }, { id: 'sa-1' })).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });

  it('e idempotente apos uma execucao bem-sucedida, sem nova auditoria ou timeline', async () => {
    await service.execute({ confirmation: DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION, expectedCandidateCount: 1 }, { id: 'sa-1' });
    lockedBuilder.getMany.mockResolvedValueOnce([]);
    const result = await service.execute({ confirmation: DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION, expectedCandidateCount: 1 }, { id: 'sa-1' });

    expect(result).toMatchObject({ alreadyClean: true, updatedCount: 0, operationId: null });
    expect(update).toHaveBeenCalledTimes(1);
    expect(auditSave).toHaveBeenCalledTimes(1);
    expect(timelineSave).toHaveBeenCalledTimes(1);
  });

  it('propaga falha de auditoria para rollback transacional', async () => {
    auditSave.mockRejectedValueOnce(new Error('audit unavailable'));
    await expect(service.execute({ confirmation: DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION, expectedCandidateCount: 1 }, { id: 'sa-1' })).rejects.toThrow('audit unavailable');
  });

  it('propaga falha de timeline para rollback transacional', async () => {
    timelineSave.mockRejectedValueOnce(new Error('timeline unavailable'));
    await expect(service.execute({ confirmation: DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION, expectedCandidateCount: 1 }, { id: 'sa-1' })).rejects.toThrow('timeline unavailable');
  });
});
