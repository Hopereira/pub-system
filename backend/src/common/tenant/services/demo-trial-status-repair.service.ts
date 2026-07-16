import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { AuditAction, AuditLog } from '../../../modulos/audit/entities/audit-log.entity';
import { TenantTimelineEvent } from '../../../modulos/tenant-timeline/entities/tenant-timeline-event.entity';
import { LifecycleType, Tenant, TenantStatus } from '../entities/tenant.entity';
import { applyTenantStatusTransition } from './tenant-status-transition.util';

export const DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION = 'REPAIR_DEMO_TRIAL_STATUS';

export type DemoTrialStatusRepairActor = { id?: string };

export type DemoTrialStatusRepairCandidate = {
  tenantId: string;
  tenantSlug: string;
  status: TenantStatus;
  lifecycleType: LifecycleType;
  trialEndsAt: Date | null;
};

export type ExecuteDemoTrialStatusRepairDto = {
  confirmation?: string;
  expectedCandidateCount?: number;
};

@Injectable()
export class DemoTrialStatusRepairService {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async preview() {
    const candidates = await this.findCandidates(this.tenantRepository);
    return {
      mode: 'dry-run' as const,
      candidateCount: candidates.length,
      candidates: candidates.map((tenant) => this.toCandidate(tenant)),
      generatedAt: new Date(),
      shouldEnforce: false,
    };
  }

  async execute(dto: ExecuteDemoTrialStatusRepairDto, actor: DemoTrialStatusRepairActor) {
    this.validateExecutionRequest(dto);

    return this.dataSource.transaction(async (manager) => {
      const candidates = await this.lockCandidates(manager);
      if (candidates.length === 0) {
        return this.executionResult(dto.expectedCandidateCount, 0, null, true);
      }

      if (candidates.length !== dto.expectedCandidateCount) {
        throw new ConflictException({
          code: 'DEMO_TRIAL_STATUS_REPAIR_CANDIDATE_COUNT_MISMATCH',
          expectedCandidateCount: dto.expectedCandidateCount,
          currentCandidateCount: candidates.length,
        });
      }

      const operationId = randomUUID();
      const tenantRepository = manager.getRepository(Tenant);
      const auditRepository = manager.getRepository(AuditLog);
      const timelineRepository = manager.getRepository(TenantTimelineEvent);

      for (const tenant of candidates) {
        const transition = applyTenantStatusTransition(tenant, TenantStatus.ATIVO);
        const result = await tenantRepository.update(
          {
            id: tenant.id,
            lifecycleType: LifecycleType.DEMO_INTERNAL,
            status: TenantStatus.TRIAL,
          },
          { status: tenant.status, trialEndsAt: tenant.trialEndsAt },
        );

        if (result.affected !== 1) {
          throw new ConflictException({
            code: 'DEMO_TRIAL_STATUS_REPAIR_CONCURRENT_MODIFICATION',
            tenantId: tenant.id,
          });
        }

        const metadata = {
          operationId,
          previousStatus: transition.previousStatus,
          newStatus: TenantStatus.ATIVO,
          lifecycleType: LifecycleType.DEMO_INTERNAL,
          previousTrialEndsAt: transition.previousTrialEndsAt,
          newTrialEndsAt: null,
          trialEndDateCleared: transition.trialEndDateCleared,
        };

        await auditRepository.save(auditRepository.create({
          action: AuditAction.TENANT_UPDATED,
          entityName: 'Tenant',
          entityId: tenant.id,
          tenantId: tenant.id,
          actorId: actor.id ?? null,
          source: 'DemoTrialStatusHistoricalRepair',
          severity: 'info',
          description: 'Historical demo tenant repaired from TRIAL to ATIVO.',
          oldData: {
            previousStatus: transition.previousStatus,
            lifecycleType: LifecycleType.DEMO_INTERNAL,
            previousTrialEndsAt: transition.previousTrialEndsAt,
          },
          newData: metadata,
        }));

        await timelineRepository.save(timelineRepository.create({
          tenantId: tenant.id,
          type: 'tenant_updated',
          severity: 'info',
          title: 'Historical demo trial status repaired',
          description: null,
          actorType: 'super_admin',
          actorId: actor.id ?? null,
          actorEmail: null,
          actorName: null,
          source: 'DemoTrialStatusHistoricalRepair',
          sourceId: operationId,
          metadata,
        }));
      }

      return this.executionResult(dto.expectedCandidateCount, candidates.length, operationId, false);
    });
  }

  private async findCandidates(repository: Repository<Tenant>): Promise<Tenant[]> {
    return repository.find({
      where: { lifecycleType: LifecycleType.DEMO_INTERNAL, status: TenantStatus.TRIAL },
      select: ['id', 'slug', 'status', 'lifecycleType', 'trialEndsAt', 'createdAt'],
      order: { createdAt: 'DESC', id: 'ASC' },
    });
  }

  private async lockCandidates(manager: EntityManager): Promise<Tenant[]> {
    return manager.getRepository(Tenant)
      .createQueryBuilder('tenant')
      .setLock('pessimistic_write')
      .select(['tenant.id', 'tenant.slug', 'tenant.status', 'tenant.lifecycleType', 'tenant.trialEndsAt', 'tenant.createdAt'])
      .where('tenant.lifecycleType = :lifecycleType', { lifecycleType: LifecycleType.DEMO_INTERNAL })
      .andWhere('tenant.status = :trialStatus', { trialStatus: TenantStatus.TRIAL })
      .orderBy('tenant.createdAt', 'DESC')
      .addOrderBy('tenant.id', 'ASC')
      .getMany();
  }

  private validateExecutionRequest(dto: ExecuteDemoTrialStatusRepairDto): void {
    if (dto?.confirmation !== DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION) {
      throw new BadRequestException({ code: 'DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION_INVALID' });
    }
    if (!Number.isInteger(dto.expectedCandidateCount) || dto.expectedCandidateCount < 0) {
      throw new BadRequestException({ code: 'DEMO_TRIAL_STATUS_REPAIR_EXPECTED_COUNT_INVALID' });
    }
  }

  private executionResult(expectedCandidateCount: number, updatedCount: number, operationId: string | null, alreadyClean: boolean) {
    return {
      mode: 'executed' as const,
      alreadyClean,
      operationId,
      expectedCandidateCount,
      updatedCount,
      unchangedCount: 0,
      executedAt: new Date(),
      shouldEnforce: false,
    };
  }

  private toCandidate(tenant: Tenant): DemoTrialStatusRepairCandidate {
    return {
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      status: tenant.status,
      lifecycleType: tenant.lifecycleType,
      trialEndsAt: tenant.trialEndsAt,
    };
  }
}
