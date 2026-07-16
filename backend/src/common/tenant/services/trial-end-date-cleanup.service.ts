import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager, IsNull, Not, Repository } from 'typeorm';
import { AuditAction, AuditLog } from '../../../modulos/audit/entities/audit-log.entity';
import { LifecycleType, Tenant, TenantStatus } from '../entities/tenant.entity';

export const TRIAL_END_DATE_CLEANUP_CONFIRMATION = 'CLEAR_NON_TRIAL_TRIAL_END_DATES';

export type TrialEndDateCleanupActor = {
  id?: string;
};

export type TrialEndDateCleanupCandidate = {
  tenantId: string;
  tenantSlug: string;
  status: TenantStatus;
  lifecycleType: LifecycleType;
  trialEndsAt: Date;
};

export type ExecuteTrialEndDateCleanupDto = {
  confirmation?: string;
  expectedCandidateCount?: number;
};

@Injectable()
export class TrialEndDateCleanupService {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async preview() {
    const [candidates, excludedTrialCount] = await Promise.all([
      this.findCandidates(this.tenantRepository),
      this.tenantRepository.count({
        where: {
          status: TenantStatus.TRIAL,
          trialEndsAt: Not(IsNull()),
        },
      }),
    ]);

    return {
      mode: 'dry-run' as const,
      candidateCount: candidates.length,
      excludedTrialCount,
      candidates: candidates.map((tenant) => this.toCandidate(tenant)),
      generatedAt: new Date(),
      shouldEnforce: false,
    };
  }

  async execute(dto: ExecuteTrialEndDateCleanupDto, actor: TrialEndDateCleanupActor) {
    this.validateExecutionRequest(dto);

    return this.dataSource.transaction(async (manager) => {
      const candidates = await this.lockCandidates(manager);

      if (candidates.length === 0) {
        return {
          mode: 'executed' as const,
          alreadyClean: true,
          operationId: null,
          expectedCandidateCount: dto.expectedCandidateCount,
          updatedCount: 0,
          unchangedCount: 0,
          skippedTrialCount: 0,
          executedAt: new Date(),
          shouldEnforce: false,
        };
      }

      if (candidates.length !== dto.expectedCandidateCount) {
        throw new ConflictException({
          code: 'TRIAL_END_DATE_CLEANUP_CANDIDATE_COUNT_MISMATCH',
          expectedCandidateCount: dto.expectedCandidateCount,
          currentCandidateCount: candidates.length,
        });
      }

      const operationId = randomUUID();
      const tenantRepository = manager.getRepository(Tenant);
      const auditRepository = manager.getRepository(AuditLog);

      for (const tenant of candidates) {
        const result = await tenantRepository.update(
          {
            id: tenant.id,
            status: Not(TenantStatus.TRIAL),
            trialEndsAt: Not(IsNull()),
          },
          { trialEndsAt: null },
        );

        if (result.affected !== 1) {
          throw new ConflictException({
            code: 'TRIAL_END_DATE_CLEANUP_CONCURRENT_MODIFICATION',
            tenantId: tenant.id,
          });
        }

        await auditRepository.save(
          auditRepository.create({
            action: AuditAction.TENANT_UPDATED,
            entityName: 'Tenant',
            entityId: tenant.id,
            tenantId: tenant.id,
            actorId: actor.id ?? null,
            source: 'TrialEndDateCleanup',
            severity: 'info',
            description: 'Historical non-trial trial end date cleared.',
            oldData: {
              previousStatus: tenant.status,
              lifecycleType: tenant.lifecycleType,
              previousTrialEndsAt: tenant.trialEndsAt,
            },
            newData: {
              newTrialEndsAt: null,
              trialEndDateCleared: true,
              operationId,
            },
          }),
        );
      }

      return {
        mode: 'executed' as const,
        alreadyClean: false,
        operationId,
        expectedCandidateCount: dto.expectedCandidateCount,
        updatedCount: candidates.length,
        unchangedCount: 0,
        skippedTrialCount: 0,
        executedAt: new Date(),
        shouldEnforce: false,
      };
    });
  }

  private async findCandidates(repository: Repository<Tenant>): Promise<Tenant[]> {
    return repository.find({
      where: {
        status: Not(TenantStatus.TRIAL),
        trialEndsAt: Not(IsNull()),
      },
      select: ['id', 'slug', 'status', 'lifecycleType', 'trialEndsAt', 'createdAt'],
      order: { createdAt: 'DESC', id: 'ASC' },
    });
  }

  private async lockCandidates(manager: EntityManager): Promise<Tenant[]> {
    return manager
      .getRepository(Tenant)
      .createQueryBuilder('tenant')
      .setLock('pessimistic_write')
      .select([
        'tenant.id',
        'tenant.slug',
        'tenant.status',
        'tenant.lifecycleType',
        'tenant.trialEndsAt',
        'tenant.createdAt',
      ])
      .where('tenant.status <> :trialStatus', { trialStatus: TenantStatus.TRIAL })
      .andWhere('tenant.trialEndsAt IS NOT NULL')
      .orderBy('tenant.createdAt', 'DESC')
      .addOrderBy('tenant.id', 'ASC')
      .getMany();
  }

  private validateExecutionRequest(dto: ExecuteTrialEndDateCleanupDto): void {
    if (dto?.confirmation !== TRIAL_END_DATE_CLEANUP_CONFIRMATION) {
      throw new BadRequestException({ code: 'TRIAL_END_DATE_CLEANUP_CONFIRMATION_INVALID' });
    }

    if (!Number.isInteger(dto.expectedCandidateCount) || dto.expectedCandidateCount < 0) {
      throw new BadRequestException({ code: 'TRIAL_END_DATE_CLEANUP_EXPECTED_COUNT_INVALID' });
    }
  }

  private toCandidate(tenant: Tenant): TrialEndDateCleanupCandidate {
    return {
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      status: tenant.status,
      lifecycleType: tenant.lifecycleType,
      trialEndsAt: tenant.trialEndsAt as Date,
    };
  }
}
