import { Injectable, Optional } from '@nestjs/common';
import { LoggerService } from '../../common/logger/logger.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { IncidentsService } from '../incidents/incidents.service';
import { SuperAdminAlertService, SuperAdminAlertType } from '../support/super-admin-alert.service';
import { DeployEventDto, RollbackEventDto, KillSwitchEventDto, SmokeEventDto } from './dto/internal-operations-events.dto';

@Injectable()
export class InternalOperationsAlertsService {
  constructor(
    private readonly logger: LoggerService,
    private readonly auditService: AuditService,
    @Optional() private readonly incidentsService?: IncidentsService,
    @Optional() private readonly alertService?: SuperAdminAlertService,
  ) {}

  async handleDeployEvent(dto: DeployEventDto): Promise<void> {
    try {
      const meta = {
        runId: dto.runId,
        commit: dto.commit,
        branch: dto.branch,
        activeColorBefore: dto.activeColorBefore,
        activeColorAfter: dto.activeColorAfter,
        healthStatus: dto.healthStatus,
        smokeStatus: dto.smokeStatus,
        source: dto.source ?? 'github-actions',
        timestamp: dto.timestamp ?? new Date().toISOString(),
      };

      if (dto.event === 'deploy_succeeded') {
        await this.auditService.log({
          action: AuditAction.DEPLOY_EXECUTED,
          entityName: 'Deploy',
          entityId: dto.runId,
          description: `Deploy blue-green concluído: ${dto.activeColorBefore ?? '?'} → ${dto.activeColorAfter ?? '?'} (commit: ${dto.commit ?? 'unknown'})`,
          severity: 'info',
          source: dto.source ?? 'github-actions',
          newData: meta,
        });

        this.logger.log(
          `[InternalOps] deploy_succeeded: ${dto.commit ?? 'unknown'} → ${dto.activeColorAfter ?? '?'}`,
          'InternalOperationsAlertsService',
        );
      } else if (dto.event === 'deploy_failed') {
        await this.auditService.log({
          action: AuditAction.DEPLOY_FAILED,
          entityName: 'Deploy',
          entityId: dto.runId,
          description: `Deploy falhou: commit ${dto.commit ?? 'unknown'} na cor ${dto.activeColorAfter ?? '?'}`,
          severity: 'error',
          source: dto.source ?? 'github-actions',
          newData: meta,
        });

        await this.incidentsService?.autoCreateOrUpdate({
          title: 'Deploy blue-green falhou',
          service: 'api',
          source: 'deploy_pipeline',
          sourceId: dto.runId,
          severity: 'high',
          description: `Falha no deploy: commit ${dto.commit ?? 'unknown'}. Smoke: ${dto.smokeStatus ?? 'unknown'}.`,
          metadata: meta,
        });

        await this.alertService?.alert({
          type: SuperAdminAlertType.API_5XX_SPIKE,
          severity: 'warning',
          title: 'Deploy blue-green falhou',
          message: `Commit ${dto.commit ?? 'unknown'} não passou nos checks de health/smoke. Verificar logs do CI.`,
          source: 'deploy_pipeline',
          actionRoute: '/super-admin/incidentes',
        });
      } else if (dto.event === 'deploy_started') {
        this.logger.log(
          `[InternalOps] deploy_started: commit ${dto.commit ?? 'unknown'} (runId: ${dto.runId ?? 'unknown'})`,
          'InternalOperationsAlertsService',
        );
      }
    } catch (e: any) {
      this.logger.warn(`[InternalOps] handleDeployEvent falhou (non-blocking): ${e?.message}`, 'InternalOperationsAlertsService');
    }
  }

  async handleRollbackEvent(dto: RollbackEventDto): Promise<void> {
    try {
      const meta = {
        fromColor: dto.fromColor,
        toColor: dto.toColor,
        reason: dto.reason,
        commitBefore: dto.commitBefore,
        commitAfter: dto.commitAfter,
        durationMs: dto.durationMs,
        source: dto.source ?? 'rollback-global.sh',
        timestamp: dto.timestamp ?? new Date().toISOString(),
      };

      if (dto.event === 'rollback_executed') {
        await this.auditService.log({
          action: AuditAction.ROLLBACK_EXECUTED,
          entityName: 'Rollback',
          description: `Rollback global executado: ${dto.fromColor ?? '?'} → ${dto.toColor ?? '?'} (motivo: ${dto.reason ?? 'unknown'})`,
          severity: 'critical',
          source: dto.source ?? 'rollback-global.sh',
          newData: meta,
        });

        await this.incidentsService?.autoCreateOrUpdate({
          title: `Rollback global executado: ${dto.fromColor ?? '?'} → ${dto.toColor ?? '?'}`,
          service: 'api',
          source: 'rollback_global',
          severity: 'critical',
          description: `Rollback P0 acionado. Motivo: ${dto.reason ?? 'unknown'}. Commit anterior: ${dto.commitBefore ?? 'unknown'}.`,
          metadata: meta,
        });

        await this.alertService?.alert({
          type: SuperAdminAlertType.BACKUP_FAILED,
          severity: 'critical',
          title: 'Rollback global executado — P0',
          message: `Rollback de ${dto.fromColor ?? '?'} para ${dto.toColor ?? '?'}. Motivo: ${dto.reason ?? 'unknown'}.`,
          source: 'rollback_global',
          actionRoute: '/super-admin/incidentes',
        });
      } else if (dto.event === 'rollback_failed') {
        await this.auditService.log({
          action: AuditAction.ROLLBACK_FAILED,
          entityName: 'Rollback',
          description: `Rollback falhou: ${dto.fromColor ?? '?'} → ${dto.toColor ?? '?'}`,
          severity: 'critical',
          source: dto.source ?? 'rollback-global.sh',
          newData: meta,
        });

        await this.incidentsService?.autoCreateOrUpdate({
          title: 'Rollback global FALHOU — P0 crítico',
          service: 'api',
          source: 'rollback_global',
          severity: 'critical',
          description: `O rollback falhou. Sistema pode estar instável. Intervenção manual necessária.`,
          metadata: meta,
        });

        await this.alertService?.alert({
          type: SuperAdminAlertType.BACKUP_FAILED,
          severity: 'critical',
          title: 'Rollback global FALHOU — intervenção manual necessária',
          message: `O rollback de ${dto.fromColor ?? '?'} para ${dto.toColor ?? '?'} falhou. Sistema pode estar instável.`,
          source: 'rollback_global',
          actionRoute: '/super-admin/incidentes',
        });
      }
    } catch (e: any) {
      this.logger.warn(`[InternalOps] handleRollbackEvent falhou (non-blocking): ${e?.message}`, 'InternalOperationsAlertsService');
    }
  }

  async handleKillSwitchEvent(dto: KillSwitchEventDto): Promise<void> {
    try {
      const meta = {
        flag: dto.flag,
        oldValue: dto.oldValue,
        newValue: dto.newValue,
        action: dto.action,
        source: dto.source ?? 'emergency-flags.sh',
        timestamp: dto.timestamp ?? new Date().toISOString(),
      };

      await this.auditService.log({
        action: AuditAction.KILL_SWITCH_CHANGED,
        entityName: 'KillSwitch',
        entityId: dto.flag,
        description: `Kill switch alterado: ${dto.flag} → ${dto.newValue ?? 'unknown'} (era: ${dto.oldValue ?? 'unknown'})`,
        severity: 'warning',
        source: dto.source ?? 'emergency-flags.sh',
        newData: meta,
      });

      const isCriticalDisabled = dto.action === 'disable' && this.isCriticalFlag(dto.flag);
      const severity = isCriticalDisabled ? 'critical' : 'warning';

      await this.alertService?.alert({
        type: SuperAdminAlertType.API_5XX_SPIKE,
        severity,
        title: `Kill switch ${dto.action === 'disable' ? 'desativado' : 'ativado'}: ${dto.flag}`,
        message: `Flag ${dto.flag} alterada de ${dto.oldValue ?? '?'} para ${dto.newValue ?? '?'} via emergency-flags.sh.`,
        source: 'emergency_flags',
        actionRoute: '/super-admin/incidentes',
      });

      if (isCriticalDisabled) {
        await this.incidentsService?.autoCreateOrUpdate({
          title: `Kill switch crítico desativado: ${dto.flag}`,
          service: 'api',
          source: 'emergency_flags',
          severity: 'high',
          description: `Flag crítica ${dto.flag} foi desativada via emergency-flags.sh.`,
          metadata: meta,
        });
      }

      this.logger.log(
        `[InternalOps] kill_switch_changed: ${dto.flag} → ${dto.newValue ?? 'unknown'}`,
        'InternalOperationsAlertsService',
      );
    } catch (e: any) {
      this.logger.warn(`[InternalOps] handleKillSwitchEvent falhou (non-blocking): ${e?.message}`, 'InternalOperationsAlertsService');
    }
  }

  async handleSmokeEvent(dto: SmokeEventDto): Promise<void> {
    try {
      const meta = {
        target: dto.target,
        activeColor: dto.activeColor,
        checks: dto.checks ?? [],
        source: dto.source ?? 'deploy-blue-green.sh',
        timestamp: dto.timestamp ?? new Date().toISOString(),
      };

      if (dto.event === 'smoke_failed') {
        await this.auditService.log({
          action: AuditAction.SMOKE_FAILED,
          entityName: 'Smoke',
          description: `Smoke crítico falhou: target=${dto.target ?? 'unknown'} color=${dto.activeColor ?? 'unknown'}`,
          severity: 'error',
          source: dto.source ?? 'deploy-blue-green.sh',
          newData: meta,
        });

        await this.incidentsService?.autoCreateOrUpdate({
          title: `Smoke crítico falhou — ${dto.target ?? 'unknown'}`,
          service: 'api',
          source: 'smoke_check',
          severity: 'high',
          description: `Smoke pós-deploy falhou em ${dto.target ?? 'unknown'} (cor: ${dto.activeColor ?? 'unknown'}).`,
          metadata: meta,
        });

        await this.alertService?.alert({
          type: SuperAdminAlertType.API_5XX_SPIKE,
          severity: 'critical',
          title: 'Smoke crítico falhou',
          message: `Smoke check pós-deploy falhou em ${dto.target ?? 'unknown'}. API pode estar degradada.`,
          source: 'smoke_check',
          actionRoute: '/super-admin/incidentes',
        });
      } else if (dto.event === 'smoke_passed') {
        await this.auditService.log({
          action: AuditAction.SMOKE_PASSED,
          entityName: 'Smoke',
          description: `Smoke crítico passou: target=${dto.target ?? 'unknown'} color=${dto.activeColor ?? 'unknown'}`,
          severity: 'info',
          source: dto.source ?? 'deploy-blue-green.sh',
          newData: meta,
        });

        this.logger.log(
          `[InternalOps] smoke_passed: target=${dto.target ?? 'unknown'} color=${dto.activeColor ?? 'unknown'}`,
          'InternalOperationsAlertsService',
        );
      }
    } catch (e: any) {
      this.logger.warn(`[InternalOps] handleSmokeEvent falhou (non-blocking): ${e?.message}`, 'InternalOperationsAlertsService');
    }
  }

  private isCriticalFlag(flag: string): boolean {
    const criticalFlags = [
      'AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED',
      'FUNCIONARIOS_WS_ENABLED',
      'TRIAL_LIFECYCLE_ENABLED',
      'PAYMENT_WEBHOOK_REQUIRE_SIGNATURE',
    ];
    return criticalFlags.includes(flag);
  }
}
