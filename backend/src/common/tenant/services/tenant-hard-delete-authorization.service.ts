import { BadRequestException, ForbiddenException, Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, MoreThan, Repository } from 'typeorm';
import { AuditAction } from '../../../modulos/audit/entities/audit-log.entity';
import { AuditService } from '../../../modulos/audit/audit.service';
import { Subscription, SubscriptionStatus } from '../../../modulos/payment/entities/subscription.entity';
import { TenantTimelineService } from '../../../modulos/tenant-timeline/tenant-timeline.service';
import {
  AuthorizeHardDeleteDto,
  HARD_DELETE_AUTHORIZATION_CONFIRM_TEXT,
  HARD_DELETE_AUTHORIZATION_DEFAULT_MINUTES,
  HARD_DELETE_AUTHORIZATION_MAX_MINUTES,
  HARD_DELETE_AUTHORIZATION_MIN_MINUTES,
  RevokeHardDeleteAuthorizationDto,
} from '../dto/hard-delete-authorization.dto';
import { TenantHardDeleteAuthorization } from '../entities/tenant-hard-delete-authorization.entity';
import { LifecycleType, Tenant, TenantStatus } from '../entities/tenant.entity';
import {
  DeletionReport,
  HARD_DELETE_KILL_SWITCH_REASON,
  TenantDeletionService,
  isHardDeleteKillSwitchActive,
} from './tenant-deletion.service';

type HardDeleteAuthorizationActor = {
  id?: string;
  email?: string;
  ip?: string;
  userAgent?: string;
};

type BackupStatusSnapshot = {
  status: 'unknown';
  source: 'tenant-hard-delete-authorization';
  reason: string;
};

export type HardDeleteAuthorizationView = {
  id: string;
  tenantId: string;
  tenantSlugSnapshot: string;
  tenantNameSnapshot: string;
  requestedByUserId: string | null;
  requestedByEmail: string | null;
  reason: string;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type HardDeleteEligibility = {
  canRequestAuthorization: boolean;
  canExecuteHardDelete: boolean;
  reasons: string[];
  deletionReport: DeletionReport | null;
  storageReport: DeletionReport['storage'] | null;
  backupStatus: BackupStatusSnapshot;
  activeAuthorization: HardDeleteAuthorizationView | null;
};

@Injectable()
export class TenantHardDeleteAuthorizationService {
  private readonly logger = new Logger(TenantHardDeleteAuthorizationService.name);

  constructor(
    @InjectRepository(TenantHardDeleteAuthorization)
    private readonly authorizationRepository: Repository<TenantHardDeleteAuthorization>,
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
    @Inject(forwardRef(() => TenantDeletionService))
    private readonly tenantDeletionService: TenantDeletionService,
    private readonly auditService: AuditService,
    private readonly timeline: TenantTimelineService,
  ) {}

  async getEligibility(tenantId: string, _actor: HardDeleteAuthorizationActor): Promise<HardDeleteEligibility> {
    const tenant = await this.getTenantOrThrow(tenantId);
    return this.buildEligibility(tenant);
  }

  async authorizeHardDelete(
    tenantId: string,
    dto: AuthorizeHardDeleteDto,
    actor: HardDeleteAuthorizationActor,
  ): Promise<HardDeleteAuthorizationView> {
    const tenant = await this.getTenantOrThrow(tenantId);
    const reason = this.validateReason(dto?.reason);
    const expiresInMinutes = this.validateExpiresInMinutes(dto?.expiresInMinutes);

    if (isHardDeleteKillSwitchActive()) {
      await this.recordDenied(tenant, actor, reason, HARD_DELETE_KILL_SWITCH_REASON);
      throw new ForbiddenException('Hard delete está bloqueado pelo kill switch operacional. HARD_DELETE_KILL_SWITCH_ACTIVE');
    }

    if (dto?.confirmText !== HARD_DELETE_AUTHORIZATION_CONFIRM_TEXT) {
      await this.recordDenied(tenant, actor, reason, 'CONFIRM_TEXT_INVALID');
      throw new BadRequestException(`Texto de confirmação inválido. Digite exatamente: ${HARD_DELETE_AUTHORIZATION_CONFIRM_TEXT}`);
    }

    if (dto?.confirmationToken !== tenant.slug) {
      await this.recordDenied(tenant, actor, reason, 'CONFIRMATION_TOKEN_INVALID');
      throw new ForbiddenException(`Slug de confirmação inválido. Para confirmar, informe o slug exato: "${tenant.slug}"`);
    }

    const eligibility = await this.buildEligibility(tenant);
    if (!eligibility.canRequestAuthorization || !eligibility.deletionReport) {
      await this.recordDenied(tenant, actor, reason, eligibility.reasons.join('; ') || 'NOT_ELIGIBLE');
      throw new ForbiddenException(`Autorização bloqueada: ${eligibility.reasons.join('; ') || 'tenant não elegível'}`);
    }

    const saved = await this.tenantRepository.manager.transaction(async (manager) => {
      const lockedTenant = await this.lockTenantForAuthorizationMutation(manager, tenantId);
      if (lockedTenant.slug !== dto.confirmationToken) {
        throw new ForbiddenException('Slug do tenant mudou desde a confirmação da autorização.');
      }
      if (isHardDeleteKillSwitchActive()) {
        throw new ForbiddenException('HARD_DELETE_KILL_SWITCH_ACTIVE');
      }
      const reasons = this.getLockedTenantIneligibilityReasons(lockedTenant);
      if (reasons.length > 0) {
        throw new ForbiddenException(`Autorização bloqueada: ${reasons.join('; ')}`);
      }

      const activeSubscription = await manager.getRepository(Subscription).findOne({
        where: { tenantId, status: SubscriptionStatus.ACTIVE },
      });
      if (activeSubscription) {
        throw new ForbiddenException('Autorização bloqueada: Tenant possui assinatura ativa.');
      }

      const lockedAuthorizations = await this.lockTenantAuthorizations(manager, tenantId);
      const now = new Date();
      if (lockedAuthorizations.some((item) =>
        !item.usedAt && !item.revokedAt && item.expiresAt > now,
      )) {
        throw new ForbiddenException('Já existe autorização ativa para este tenant.');
      }

      const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000);
      const authorizationRepository = manager.getRepository(TenantHardDeleteAuthorization);
      const authorization = authorizationRepository.create({
        tenantId: lockedTenant.id,
        tenantSlugSnapshot: lockedTenant.slug,
        tenantNameSnapshot: lockedTenant.nome,
        requestedByUserId: actor.id || null,
        requestedByEmail: actor.email || null,
        reason,
        deletionReportSnapshot: eligibility.deletionReport as any,
        storageReportSnapshot: eligibility.storageReport as any,
        backupStatusSnapshot: eligibility.backupStatus,
        expiresAt,
        usedAt: null,
        usedByUserId: null,
        revokedAt: null,
        revokedByUserId: null,
        revokeReason: null,
      });
      return authorizationRepository.save(authorization);
    });
    await this.recordCreated(saved, actor);
    return this.toView(saved);
  }

  async revokeAuthorization(
    tenantId: string,
    dto: RevokeHardDeleteAuthorizationDto,
    actor: HardDeleteAuthorizationActor,
  ): Promise<HardDeleteAuthorizationView> {
    const tenant = await this.getTenantOrThrow(tenantId);
    const saved = await this.tenantRepository.manager.transaction(async (manager) => {
      await this.lockTenantForAuthorizationMutation(manager, tenantId);
      const authorizations = await this.lockTenantAuthorizations(manager, tenantId);
      const now = new Date();
      const activeAuthorization = authorizations.find((item) =>
        !item.usedAt && !item.revokedAt && item.expiresAt > now,
      );
      if (!activeAuthorization) {
        throw new BadRequestException('Não há autorização ativa para revogar.');
      }

      activeAuthorization.revokedAt = now;
      activeAuthorization.revokedByUserId = actor.id || null;
      activeAuthorization.revokeReason = this.normalizeOptionalReason(dto?.reason);
      return manager.getRepository(TenantHardDeleteAuthorization).save(activeAuthorization);
    });
    await this.recordRevoked(tenant, saved, actor);
    return this.toView(saved);
  }

  async findActiveAuthorization(tenantId: string): Promise<TenantHardDeleteAuthorization | null> {
    return this.authorizationRepository.findOne({
      where: {
        tenantId,
        usedAt: IsNull(),
        revokedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
      order: { createdAt: 'DESC' },
    });
  }

  async assertActiveAuthorizationForHardDelete(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<TenantHardDeleteAuthorization> {
    const repository = manager
      ? manager.getRepository(TenantHardDeleteAuthorization)
      : this.authorizationRepository;
    const authorization = manager
      ? (await repository.find({
          where: { tenantId },
          order: { createdAt: 'DESC', id: 'DESC' },
          lock: { mode: 'pessimistic_write' },
        }))[0]
      : await repository.findOne({
          where: { tenantId },
          order: { createdAt: 'DESC' },
        });

    if (!authorization) {
      throw new ForbiddenException('HARD_DELETE_AUTHORIZATION_REQUIRED');
    }
    if (authorization.usedAt) {
      throw new ForbiddenException('HARD_DELETE_AUTHORIZATION_ALREADY_USED');
    }
    if (authorization.revokedAt) {
      throw new ForbiddenException('HARD_DELETE_AUTHORIZATION_REVOKED');
    }
    if (authorization.expiresAt <= new Date()) {
      throw new ForbiddenException('HARD_DELETE_AUTHORIZATION_EXPIRED');
    }

    return authorization;
  }

  async markAuthorizationUsedForHardDelete(
    tenantId: string,
    actor: HardDeleteAuthorizationActor,
    manager: EntityManager,
    options: { deferAudit?: boolean } = {},
  ): Promise<Date> {
    const usedAt = new Date();
    const result = await manager.update(
      TenantHardDeleteAuthorization,
      {
        tenantId,
        usedAt: IsNull(),
        revokedAt: IsNull(),
        expiresAt: MoreThan(usedAt),
      },
      {
        usedAt,
        usedByUserId: actor.id || null,
      },
    );

    if (result.affected !== 1) {
      throw new ForbiddenException('HARD_DELETE_AUTHORIZATION_CONSUME_FAILED');
    }

    if (!options.deferAudit) await this.recordAuthorizationUsedForHardDelete(tenantId, actor, usedAt);
    return usedAt;
  }

  async recordAuthorizationUsedForHardDelete(
    tenantId: string,
    actor: HardDeleteAuthorizationActor,
    usedAt: Date,
  ): Promise<void> {
    await this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETE_REQUESTED,
      entityName: 'TenantHardDeleteAuthorization',
      entityId: tenantId,
      newData: { tenantIdSnapshot: tenantId, usedAt, usedByUserId: actor.id || null },
      description: `Autorização temporária de hard delete consumida para tenant ${tenantId}.`,
      actorId: actor.id,
      funcionarioEmail: actor.email,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });
  }

  async markUsed(authorizationId: string, usedByUserId: string | null): Promise<void> {
    await this.authorizationRepository.update(
      { id: authorizationId, usedAt: IsNull(), revokedAt: IsNull() },
      { usedAt: new Date(), usedByUserId },
    );
  }

  private async buildEligibility(tenant: Tenant): Promise<HardDeleteEligibility> {
    const reasons: string[] = [];
    let deletionReport: DeletionReport | null = null;
    let storageReport: DeletionReport['storage'] | null = null;

    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      reasons.push('Tenant é DEMO_INTERNAL — protegido contra hard delete.');
    }
    if (tenant.status === TenantStatus.ATIVO) {
      reasons.push('Tenant está ATIVO. Suspenda ou desative antes de autorizar hard delete.');
    }
    if (tenant.status === TenantStatus.TRIAL) {
      reasons.push('Tenant está em TRIAL. Encerre o trial antes de autorizar hard delete.');
    }
    if (!tenant.scheduledDeletionAt) {
      reasons.push('Tenant não possui scheduledDeletionAt definido.');
    } else if (tenant.scheduledDeletionAt > new Date()) {
      reasons.push(`scheduledDeletionAt ainda não venceu (${tenant.scheduledDeletionAt.toISOString()}).`);
    }

    const activeSubscription = await this.subscriptionRepository.findOne({
      where: { tenantId: tenant.id, status: SubscriptionStatus.ACTIVE },
    });
    if (activeSubscription) {
      reasons.push('Tenant possui assinatura ativa.');
    }

    try {
      deletionReport = await this.tenantDeletionService.generateDeletionReport(tenant.id, true);
      storageReport = deletionReport.storage;

      if (deletionReport.blocked && deletionReport.blockReason) {
        reasons.push(deletionReport.blockReason);
      }
      if (storageReport?.blockedUnsafeObjects?.length) {
        reasons.push('Storage report contém blockedUnsafeObjects.');
      }
    } catch (err) {
      const message = (err as Error).message || 'erro desconhecido';
      reasons.push(`Deletion report falhou: ${message}`);
    }

    const activeAuthorization = await this.findActiveAuthorization(tenant.id);
    if (activeAuthorization) {
      reasons.push('Já existe autorização ativa para este tenant.');
    }

    const hasBlockingReasonsExceptActiveAuthorization = reasons.some(
      (reason) => reason !== 'Já existe autorização ativa para este tenant.',
    );
    const killSwitchActive = isHardDeleteKillSwitchActive();
    const executionGateReasons = killSwitchActive ? [HARD_DELETE_KILL_SWITCH_REASON] : [];
    const canRequestAuthorization = reasons.length === 0 && !killSwitchActive;

    return {
      canRequestAuthorization,
      canExecuteHardDelete: !!activeAuthorization && !hasBlockingReasonsExceptActiveAuthorization && !killSwitchActive,
      reasons: [...reasons, ...executionGateReasons],
      deletionReport,
      storageReport,
      backupStatus: this.getBackupStatusSnapshot(),
      activeAuthorization: activeAuthorization ? this.toView(activeAuthorization) : null,
    };
  }

  private async getTenantOrThrow(tenantId: string): Promise<Tenant> {
    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new BadRequestException(`Tenant ${tenantId} não encontrado`);
    }
    return tenant;
  }

  private async lockTenantForAuthorizationMutation(
    manager: EntityManager,
    tenantId: string,
  ): Promise<Tenant> {
    const tenant = await manager.getRepository(Tenant).findOne({
      where: { id: tenantId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!tenant) throw new BadRequestException(`Tenant ${tenantId} não encontrado`);

    // Match hard-delete's tenant -> subscriptions lock order. The tenant row
    // lock also blocks subscription inserts through the FK key-share lock.
    await manager.query(
      'SELECT id FROM "subscriptions" WHERE "tenantId" = $1 ORDER BY id FOR UPDATE',
      [tenantId],
    );
    return tenant;
  }

  private async lockTenantAuthorizations(
    manager: EntityManager,
    tenantId: string,
  ): Promise<TenantHardDeleteAuthorization[]> {
    return manager.getRepository(TenantHardDeleteAuthorization).find({
      where: { tenantId },
      order: { createdAt: 'DESC', id: 'DESC' },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private getLockedTenantIneligibilityReasons(tenant: Tenant): string[] {
    const reasons: string[] = [];
    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      reasons.push('Tenant é DEMO_INTERNAL — protegido contra hard delete.');
    }
    if (tenant.status === TenantStatus.ATIVO) {
      reasons.push('Tenant está ATIVO. Suspenda ou desative antes de autorizar hard delete.');
    }
    if (tenant.status === TenantStatus.TRIAL) {
      reasons.push('Tenant está em TRIAL. Encerre o trial antes de autorizar hard delete.');
    }
    if (!tenant.scheduledDeletionAt) {
      reasons.push('Tenant não possui scheduledDeletionAt definido.');
    } else if (tenant.scheduledDeletionAt > new Date()) {
      reasons.push(`scheduledDeletionAt ainda não venceu (${tenant.scheduledDeletionAt.toISOString()}).`);
    }
    return reasons;
  }

  private validateReason(reason: string | undefined): string {
    if (typeof reason !== 'string' || reason.trim().length < 10) {
      throw new BadRequestException('O campo "reason" é obrigatório e deve ter no mínimo 10 caracteres.');
    }
    if (reason.trim().length > 500) {
      throw new BadRequestException('O campo "reason" não pode ultrapassar 500 caracteres.');
    }
    return reason.trim();
  }

  private normalizeOptionalReason(reason: string | undefined): string | null {
    if (typeof reason !== 'string') return null;
    const trimmed = reason.trim();
    if (!trimmed) return null;
    if (trimmed.length > 500) {
      throw new BadRequestException('O campo "reason" não pode ultrapassar 500 caracteres.');
    }
    return trimmed;
  }

  private validateExpiresInMinutes(value: number | undefined): number {
    const normalized = value ?? HARD_DELETE_AUTHORIZATION_DEFAULT_MINUTES;
    if (!Number.isInteger(normalized)) {
      throw new BadRequestException('expiresInMinutes deve ser um número inteiro.');
    }
    if (normalized < HARD_DELETE_AUTHORIZATION_MIN_MINUTES) {
      throw new BadRequestException(`expiresInMinutes deve ser no mínimo ${HARD_DELETE_AUTHORIZATION_MIN_MINUTES}.`);
    }
    if (normalized > HARD_DELETE_AUTHORIZATION_MAX_MINUTES) {
      throw new BadRequestException(`expiresInMinutes deve ser no máximo ${HARD_DELETE_AUTHORIZATION_MAX_MINUTES}.`);
    }
    return normalized;
  }

  private getBackupStatusSnapshot(): BackupStatusSnapshot {
    return {
      status: 'unknown',
      source: 'tenant-hard-delete-authorization',
      reason: 'Nenhum serviço de backup por tenant confiável foi integrado a esta autorização neste PR.',
    };
  }

  private async recordCreated(
    authorization: TenantHardDeleteAuthorization,
    actor: HardDeleteAuthorizationActor,
  ): Promise<void> {
    await this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETE_AUTHORIZATION_CREATED,
      entityName: 'TenantHardDeleteAuthorization',
      entityId: authorization.id,
      newData: this.toView(authorization),
      description: `Autorização temporária de hard delete criada para tenant ${authorization.tenantSlugSnapshot}.`,
      reason: authorization.reason,
      tenantId: authorization.tenantId,
      actorId: actor.id,
      funcionarioEmail: actor.email,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });

    this.timeline.recordEvent({
      tenantId: authorization.tenantId,
      type: 'tenant_hard_delete_requested',
      severity: 'critical',
      title: 'Autorização de hard delete criada',
      description: `Hard delete liberado temporariamente até ${authorization.expiresAt.toISOString()}.`,
      actorType: 'super_admin',
      actorId: actor.id,
      actorEmail: actor.email,
      metadata: { phase: 'hard_delete_authorization_created', authorizationId: authorization.id },
    });

    this.logger.warn(`Autorização de hard delete criada para tenant ${authorization.tenantSlugSnapshot}`);
  }

  private async recordDenied(
    tenant: Tenant,
    actor: HardDeleteAuthorizationActor,
    reason: string,
    blockReason: string,
  ): Promise<void> {
    await this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETE_AUTHORIZATION_DENIED,
      entityName: 'Tenant',
      entityId: tenant.id,
      oldData: { status: tenant.status, lifecycleType: tenant.lifecycleType, slug: tenant.slug },
      description: `Autorização de hard delete negada para tenant ${tenant.slug}. Motivo: ${blockReason}`,
      reason,
      tenantId: tenant.id,
      actorId: actor.id,
      funcionarioEmail: actor.email,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });

    this.timeline.recordEvent({
      tenantId: tenant.id,
      type: 'tenant_hard_delete_requested',
      severity: 'error',
      title: 'Autorização de hard delete negada',
      description: `Solicitação de autorização bloqueada. Motivo: ${blockReason}`,
      actorType: 'super_admin',
      actorId: actor.id,
      actorEmail: actor.email,
      metadata: { phase: 'hard_delete_authorization_denied', blockReason },
    });
  }

  private async recordRevoked(
    tenant: Tenant,
    authorization: TenantHardDeleteAuthorization,
    actor: HardDeleteAuthorizationActor,
  ): Promise<void> {
    await this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETE_AUTHORIZATION_REVOKED,
      entityName: 'TenantHardDeleteAuthorization',
      entityId: authorization.id,
      oldData: { tenantId: tenant.id, slug: tenant.slug },
      newData: this.toView(authorization),
      description: `Autorização de hard delete revogada para tenant ${tenant.slug}.`,
      reason: authorization.revokeReason || undefined,
      tenantId: tenant.id,
      actorId: actor.id,
      funcionarioEmail: actor.email,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });

    this.timeline.recordEvent({
      tenantId: tenant.id,
      type: 'tenant_hard_delete_requested',
      severity: 'warning',
      title: 'Autorização de hard delete revogada',
      description: 'Janela temporária de hard delete foi revogada.',
      actorType: 'super_admin',
      actorId: actor.id,
      actorEmail: actor.email,
      metadata: { phase: 'hard_delete_authorization_revoked', authorizationId: authorization.id },
    });
  }

  private toView(authorization: TenantHardDeleteAuthorization): HardDeleteAuthorizationView {
    return {
      id: authorization.id,
      tenantId: authorization.tenantId,
      tenantSlugSnapshot: authorization.tenantSlugSnapshot,
      tenantNameSnapshot: authorization.tenantNameSnapshot,
      requestedByUserId: authorization.requestedByUserId,
      requestedByEmail: authorization.requestedByEmail,
      reason: authorization.reason,
      expiresAt: authorization.expiresAt,
      usedAt: authorization.usedAt,
      revokedAt: authorization.revokedAt,
      createdAt: authorization.createdAt,
      updatedAt: authorization.updatedAt,
    };
  }
}
