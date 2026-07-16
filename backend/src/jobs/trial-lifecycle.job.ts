import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual, Not, IsNull } from 'typeorm';
import { Tenant, TenantStatus, LifecycleType } from '../common/tenant/entities/tenant.entity';
import { AuditService } from '../modulos/audit/audit.service';
import { AuditAction } from '../modulos/audit/entities/audit-log.entity';
import { TenantTimelineService } from '../modulos/tenant-timeline/tenant-timeline.service';
import { EmailService } from '../common/email/email.service';
import { Funcionario } from '../modulos/funcionario/entities/funcionario.entity';
import { Cargo } from '../modulos/funcionario/enums/cargo.enum';
import { SuperAdminAlertService, SuperAdminAlertType } from '../modulos/support/super-admin-alert.service';
import { applyTenantStatusTransition } from '../common/tenant/services/tenant-status-transition.util';

/**
 * TrialLifecycleJob — Jobs automáticos de lifecycle de trial.
 *
 * Escopo da Sprint 3:
 *  - Enviar e-mail de aviso 3 dias antes do fim do trial
 *  - Enviar e-mail no dia que o trial vence
 *  - Suspender tenants com trial vencido (apenas se autoSuspendEnabled = true)
 *  - Enviar e-mail de suspensão por trial vencido
 *  - Após 30 dias suspenso: seta scheduledDeletionAt = now + 15d + envia e-mail de aviso
 *
 * Fora do escopo:
 *  - Delete automático
 *  - Anonimização automática
 *  - Hard delete automático
 */
@Injectable()
export class TrialLifecycleJob {
  private readonly logger = new Logger(TrialLifecycleJob.name);

  private errorsConsecutivos = 0;
  private readonly MAX_ERRORS_LOG = 3;

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectRepository(Funcionario)
    private readonly funcionarioRepository: Repository<Funcionario>,
    private readonly auditService: AuditService,
    private readonly timeline: TenantTimelineService,
    private readonly email: EmailService,
    @Optional() private readonly alertService?: SuperAdminAlertService,
  ) {}

  private isAutomationEnabled(): boolean {
    return process.env.TRIAL_LIFECYCLE_AUTOMATION_ENABLED === 'true';
  }

  private logSuppressed(job: string, candidateCount: number): void {
    this.logger.warn({
      event: 'trial lifecycle automation suppressed',
      job,
      candidateCount,
      mode: 'observe',
      automationEnabled: false,
    });
  }

  /**
   * Roda uma vez por dia às 08:00.
   * Envia e-mails de aviso 3 dias antes e no dia de vencimento do trial.
   */
  @Cron('0 8 * * *')
  async sendTrialExpirationWarnings(): Promise<void> {
    try {
      this.logger.log('📧 [TrialLifecycle] Verificando avisos de trial expirando...');

      const now = new Date();

      const in3Days = new Date(now);
      in3Days.setDate(in3Days.getDate() + 3);
      in3Days.setHours(23, 59, 59, 999);

      const in3DaysStart = new Date(now);
      in3DaysStart.setDate(in3DaysStart.getDate() + 3);
      in3DaysStart.setHours(0, 0, 0, 0);

      const todayStart = new Date(now);
      todayStart.setHours(0, 0, 0, 0);
      const todayEnd = new Date(now);
      todayEnd.setHours(23, 59, 59, 999);

      const expirando = await this.tenantRepository
        .createQueryBuilder('t')
        .where('t.status = :status', { status: TenantStatus.TRIAL })
        .andWhere('t.lifecycle_type = :normal', { normal: LifecycleType.NORMAL })
        .andWhere('t.trial_ends_at IS NOT NULL')
        .andWhere('t.trial_ends_at BETWEEN :start AND :end', { start: todayStart, end: in3Days })
        .getMany();

      this.logger.log(`📧 [TrialLifecycle] ${expirando.length} tenant(s) com trial expirando`);

      if (!this.isAutomationEnabled()) {
        this.logSuppressed('sendTrialExpirationWarnings', expirando.length);
        return;
      }

      for (const tenant of expirando) {
        const admin = await this.getAdminEmail(tenant);
        if (!admin) continue;

        const daysLeft = this.calcDaysLeft(tenant.trialEndsAt!, now);

        if (daysLeft > 0 && daysLeft <= 3) {
          await this.email.sendTrialExpiringEmail({
            to: admin.email,
            nomeEstabelecimento: tenant.slug,
            nomeAdmin: admin.nome,
            daysLeft,
            trialEndsAt: tenant.trialEndsAt!,
          });

          this.timeline.recordEvent({
            tenantId: tenant.id,
            type: 'tenant_updated',
            severity: 'info',
            title: `E-mail de aviso enviado — trial vence em ${daysLeft} dia${daysLeft === 1 ? '' : 's'}`,
            description: `E-mail enviado para ${admin.email}`,
            actorType: 'system',
            metadata: { daysLeft, trialEndsAt: tenant.trialEndsAt },
          });

          this.logger.log(`📧 Aviso de trial (${daysLeft}d) enviado para ${admin.email} — ${tenant.slug}`);
        } else if (daysLeft === 0) {
          await this.email.sendTrialExpiringEmail({
            to: admin.email,
            nomeEstabelecimento: tenant.slug,
            nomeAdmin: admin.nome,
            daysLeft: 0,
            trialEndsAt: tenant.trialEndsAt!,
          });

          this.timeline.recordEvent({
            tenantId: tenant.id,
            type: 'tenant_updated',
            severity: 'warning',
            title: 'E-mail de aviso enviado — trial vence hoje',
            description: `E-mail enviado para ${admin.email}`,
            actorType: 'system',
            metadata: { daysLeft: 0, trialEndsAt: tenant.trialEndsAt },
          });

          this.alertService?.alert({
            type: SuperAdminAlertType.TRIAL_EXPIRING_NO_ACTIVITY,
            severity: 'warning',
            title: `Trial vence hoje sem conversão`,
            message: `Um tenant em período de trial vence hoje e ainda não converteu para plano pago.`,
            source: 'trial_lifecycle',
            tenantId: tenant.id,
          }).catch(() => {});

          this.logger.log(`📧 Aviso de trial (hoje) enviado para ${admin.email} — ${tenant.slug}`);
        }
      }

      this.resetErrors();
    } catch (err: any) {
      this.handleError(err, 'sendTrialExpirationWarnings');
    }
  }

  /**
   * Roda uma vez por hora.
   * Suspende tenants com trial vencido se autoSuspendEnabled = true.
   * Envia e-mail de suspensão.
   */
  @Cron('0 * * * *')
  async autoSuspendExpiredTrials(): Promise<void> {
    try {
      const now = new Date();

      const expired = await this.tenantRepository
        .createQueryBuilder('t')
        .where('t.status = :status', { status: TenantStatus.TRIAL })
        .andWhere('t.lifecycle_type = :normal', { normal: LifecycleType.NORMAL })
        .andWhere('t.auto_suspend_enabled = true')
        .andWhere('t.trial_ends_at IS NOT NULL')
        .andWhere('t.trial_ends_at <= :now', { now })
        .getMany();

      if (!this.isAutomationEnabled()) {
        this.logSuppressed('autoSuspendExpiredTrials', expired.length);
        return;
      }

      if (expired.length === 0) return;

      this.logger.warn(`🔒 [TrialLifecycle] Auto-suspendendo ${expired.length} tenant(s) com trial vencido`);

      for (const tenant of expired) {
        const transition = applyTenantStatusTransition(tenant, TenantStatus.SUSPENSO);
        tenant.suspendedAt = now;
        tenant.suspensionReason = `TRIAL_EXPIRED: auto-suspend job`;
        (tenant.config as any) = {
          ...tenant.config,
          suspensionReason: 'TRIAL_EXPIRED: auto-suspend job',
          suspendedAt: now.toISOString(),
          suspendedByTrialExpiration: true,
          autoSuspended: true,
        };
        await this.tenantRepository.save(tenant);

        await this.auditService.log({
          action: AuditAction.TENANT_SUSPENDED,
          entityName: 'Tenant',
          entityId: tenant.id,
          oldData: { status: transition.previousStatus, trialEndsAt: transition.previousTrialEndsAt },
          newData: { status: TenantStatus.SUSPENSO, suspensionReason: 'TRIAL_EXPIRED', autoSuspended: true, trialEndDateCleared: transition.trialEndDateCleared },
          description: `Tenant ${tenant.slug} suspenso automaticamente por trial vencido.`,
          tenantId: tenant.id,
          source: 'TrialLifecycleJob',
        });

        this.timeline.recordEvent({
          tenantId: tenant.id,
          type: 'tenant_suspended',
          severity: 'warning',
          title: 'Suspenso automaticamente por trial vencido',
          description: 'Job automático: autoSuspendEnabled=true, trial vencido.',
          actorType: 'system',
          metadata: { previousTrialEndsAt: transition.previousTrialEndsAt, trialEndDateCleared: transition.trialEndDateCleared, autoSuspended: true },
        });

        const admin = await this.getAdminEmail(tenant);
        if (admin) {
          await this.email.sendTrialSuspendedEmail({
            to: admin.email,
            nomeEstabelecimento: tenant.slug,
            nomeAdmin: admin.nome,
            suspendedAt: now,
          });
        }

        this.alertService?.alert({
          type: SuperAdminAlertType.TRIAL_SUSPENDED,
          severity: 'warning',
          title: `Trial suspenso automaticamente`,
          message: `Um tenant com trial vencido foi suspenso automaticamente pelo job de lifecycle.`,
          source: 'trial_lifecycle',
          tenantId: tenant.id,
        }).catch(() => {});
        this.logger.warn(`🔒 Tenant ${tenant.slug} auto-suspenso por trial vencido`);
      }

      this.resetErrors();
    } catch (err: any) {
      this.handleError(err, 'autoSuspendExpiredTrials');
    }
  }

  /**
   * Roda uma vez por dia às 09:00.
   * Para tenants suspensos há >= 30 dias sem scheduledDeletionAt:
   *  - seta scheduledDeletionAt = agora + 15 dias
   *  - envia e-mail de aviso de exclusão futura
   */
  @Cron('0 9 * * *')
  async scheduleDeletionForLongSuspended(): Promise<void> {
    try {
      const now = new Date();
      const thirtyDaysAgo = new Date(now);
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const candidates = await this.tenantRepository
        .createQueryBuilder('t')
        .where('t.status = :status', { status: TenantStatus.SUSPENSO })
        .andWhere('t.lifecycle_type = :normal', { normal: LifecycleType.NORMAL })
        .andWhere('t.suspended_at IS NOT NULL')
        .andWhere('t.suspended_at <= :cutoff', { cutoff: thirtyDaysAgo })
        .andWhere('t.scheduled_deletion_at IS NULL')
        .getMany();

      if (!this.isAutomationEnabled()) {
        this.logSuppressed('scheduleDeletionForLongSuspended', candidates.length);
        return;
      }

      if (candidates.length === 0) return;

      this.logger.warn(`🗑️ [TrialLifecycle] ${candidates.length} tenant(s) suspenso(s) há 30d+ — agendando exclusão`);

      for (const tenant of candidates) {
        const scheduledDeletionAt = new Date(now);
        scheduledDeletionAt.setDate(scheduledDeletionAt.getDate() + 15);

        tenant.scheduledDeletionAt = scheduledDeletionAt;
        tenant.deletionNoticeSentAt = now;
        (tenant.config as any) = {
          ...tenant.config,
          scheduledDeletionAt: scheduledDeletionAt.toISOString(),
          deletionNoticeSentAt: now.toISOString(),
        };
        await this.tenantRepository.save(tenant);

        await this.auditService.log({
          action: AuditAction.TENANT_UPDATED,
          entityName: 'Tenant',
          entityId: tenant.id,
          oldData: { scheduledDeletionAt: null },
          newData: { scheduledDeletionAt, deletionNoticeSentAt: now },
          description: `Exclusão agendada para ${scheduledDeletionAt.toISOString()} (suspenso há 30d+).`,
          tenantId: tenant.id,
          source: 'TrialLifecycleJob',
          severity: 'warning',
        });

        this.timeline.recordEvent({
          tenantId: tenant.id,
          type: 'tenant_updated',
          severity: 'critical',
          title: `Exclusão agendada para ${scheduledDeletionAt.toLocaleDateString('pt-BR')}`,
          description: 'Tenant suspenso há mais de 30 dias sem reativar.',
          actorType: 'system',
          metadata: { scheduledDeletionAt, suspendedAt: tenant.suspendedAt },
        });

        const admin = await this.getAdminEmail(tenant);
        if (admin) {
          await this.email.sendScheduledDeletionWarningEmail({
            to: admin.email,
            nomeEstabelecimento: tenant.slug,
            nomeAdmin: admin.nome,
            scheduledDeletionAt,
          });
        }

        this.logger.warn(`🗑️ Exclusão agendada: ${tenant.slug} → ${scheduledDeletionAt.toISOString()}`);
      }

      this.resetErrors();
    } catch (err: any) {
      this.handleError(err, 'scheduleDeletionForLongSuspended');
    }
  }

  private async getAdminEmail(tenant: Tenant): Promise<{ email: string; nome: string } | null> {
    try {
      const admin = await this.funcionarioRepository.findOne({
        where: { tenantId: tenant.id, cargo: Cargo.ADMIN },
        select: ['email', 'nome'],
      });
      if (!admin?.email) return null;
      return { email: admin.email, nome: admin.nome };
    } catch {
      return null;
    }
  }

  private calcDaysLeft(trialEndsAt: Date, now: Date): number {
    const end = new Date(trialEndsAt);
    end.setHours(23, 59, 59, 999);
    const diff = end.getTime() - now.getTime();
    if (diff < 0) return -1;
    return Math.floor(diff / (1000 * 60 * 60 * 24));
  }

  private resetErrors(): void {
    if (this.errorsConsecutivos > 0) {
      this.logger.log('✅ [TrialLifecycle] Conexão restaurada');
      this.errorsConsecutivos = 0;
    }
  }

  private handleError(err: any, context: string): void {
    this.errorsConsecutivos++;
    const msg = err instanceof Error ? err.message : String(err);
    if (this.errorsConsecutivos <= this.MAX_ERRORS_LOG) {
      if (msg.includes('EAI_AGAIN') || msg.includes('ECONNRESET') || msg.includes('terminated unexpectedly')) {
        this.logger.warn(`⚠️ [TrialLifecycle:${context}] Erro de conexão (${this.errorsConsecutivos}/${this.MAX_ERRORS_LOG})`);
      } else {
        this.logger.error(`❌ [TrialLifecycle:${context}]: ${msg}`);
      }
    } else if (this.errorsConsecutivos === this.MAX_ERRORS_LOG + 1) {
      this.logger.warn('⚠️ [TrialLifecycle] Suprimindo logs de erro...');
    }
  }
}
