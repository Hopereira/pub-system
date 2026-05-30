import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThanOrEqual, IsNull } from 'typeorm';
import { SuperAdminNotification } from './entities/super-admin-notification.entity';
import { AlertingService } from '../alerting/alerting.service';

export enum SuperAdminAlertType {
  BACKUP_FAILED = 'backup_failed',
  BACKUP_RECOVERED = 'backup_recovered',
  RESTORE_TEST_FAILED = 'restore_test_failed',
  RESTORE_TEST_RECOVERED = 'restore_test_recovered',
  SLA_WARNING = 'sla_warning',
  SLA_BREACHED = 'sla_breached',
  SLA_FIRST_RESPONSE_BREACHED = 'sla_first_response_breached',
  SLA_RESOLUTION_BREACHED = 'sla_resolution_breached',
  TICKET_CRITICAL = 'ticket_critical',
  TICKET_ENTERPRISE = 'ticket_enterprise',
  CLIENT_ERRORS_SPIKE = 'client_errors_spike',
  API_5XX_SPIKE = 'api_5xx_spike',
  UPLOAD_413 = 'upload_413',
  TRIAL_EXPIRING_NO_ACTIVITY = 'trial_expiring_no_activity',
  TRIAL_SUSPENDED = 'trial_suspended',
  LEAD_STALE = 'lead_stale',
}

export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface CreateAlertParams {
  type: SuperAdminAlertType | string;
  severity: AlertSeverity;
  title: string;
  message?: string;
  source?: string;
  sourceId?: string;
  tenantId?: string | null;
  actionRoute?: string;
  dedupWindowMinutes?: number;
}

const DEFAULT_DEDUP_WINDOWS: Record<AlertSeverity, number> = {
  critical: 30,
  warning: 120,
  info: 1440,
};

const ACTION_ROUTES: Partial<Record<SuperAdminAlertType, string>> = {
  [SuperAdminAlertType.BACKUP_FAILED]: '/super-admin/backups',
  [SuperAdminAlertType.BACKUP_RECOVERED]: '/super-admin/backups',
  [SuperAdminAlertType.RESTORE_TEST_FAILED]: '/super-admin/backups',
  [SuperAdminAlertType.RESTORE_TEST_RECOVERED]: '/super-admin/backups',
  [SuperAdminAlertType.SLA_WARNING]: '/super-admin/suporte',
  [SuperAdminAlertType.SLA_BREACHED]: '/super-admin/suporte',
  [SuperAdminAlertType.SLA_FIRST_RESPONSE_BREACHED]: '/super-admin/suporte',
  [SuperAdminAlertType.SLA_RESOLUTION_BREACHED]: '/super-admin/suporte',
  [SuperAdminAlertType.TICKET_CRITICAL]: '/super-admin/suporte',
  [SuperAdminAlertType.TICKET_ENTERPRISE]: '/super-admin/suporte',
  [SuperAdminAlertType.CLIENT_ERRORS_SPIKE]: '/super-admin/erros',
  [SuperAdminAlertType.API_5XX_SPIKE]: '/super-admin/erros',
  [SuperAdminAlertType.UPLOAD_413]: '/super-admin/erros',
  [SuperAdminAlertType.TRIAL_EXPIRING_NO_ACTIVITY]: '/super-admin/tenants',
  [SuperAdminAlertType.TRIAL_SUSPENDED]: '/super-admin/tenants',
  [SuperAdminAlertType.LEAD_STALE]: '/super-admin/leads',
};

/**
 * SuperAdminAlertService — serviço unificado de alertas para o Super Admin.
 *
 * Responsabilidades:
 * - Criar alertas de forma best-effort (nunca quebra o fluxo chamador)
 * - Deduplicar por type + tenantId/sourceId dentro de uma janela de tempo
 * - Atribuir actionRoute automaticamente por tipo
 * - Não expor PII, stack traces ou secrets
 */
@Injectable()
export class SuperAdminAlertService {
  private readonly logger = new Logger(SuperAdminAlertService.name);

  constructor(
    @InjectRepository(SuperAdminNotification)
    private readonly repo: Repository<SuperAdminNotification>,
    @Optional() private readonly alertingService?: AlertingService,
  ) {}

  /**
   * Cria um alerta deduplicado de forma best-effort.
   * Nunca lança exceção — falha silenciosa com log de warning.
   */
  async alert(params: CreateAlertParams): Promise<void> {
    if (process.env.SUPER_ADMIN_ALERTS_ENABLED === 'false') return;

    try {
      const envWindow = parseInt(process.env.SUPER_ADMIN_ALERTS_DEDUP_WINDOW_MINUTES ?? '0', 10) || 0;
      const windowMinutes =
        params.dedupWindowMinutes ??
        (envWindow > 0 ? envWindow : DEFAULT_DEDUP_WINDOWS[params.severity]);

      const windowStart = new Date(Date.now() - windowMinutes * 60 * 1000);

      // Dedup: mesma type + tenantId + sourceId não lida dentro da janela
      const existing = await this.repo.findOne({
        where: {
          type: params.type,
          ...(params.tenantId ? { tenantId: params.tenantId } : {}),
          ...(params.sourceId ? { sourceId: params.sourceId } : {}),
          readAt: IsNull(),
          createdAt: MoreThanOrEqual(windowStart) as any,
        },
        order: { createdAt: 'DESC' },
      });

      if (existing) {
        this.logger.debug(
          `[SuperAdminAlert] Deduplicado: type=${params.type} tenantId=${params.tenantId ?? 'global'} (última: ${existing.createdAt.toISOString()})`,
        );
        return;
      }

      const actionRoute =
        params.actionRoute ??
        (ACTION_ROUTES[params.type as SuperAdminAlertType] ?? null);

      const notification = this.repo.create({
        type: params.type,
        severity: params.severity,
        title: params.title.substring(0, 255),
        message: params.message ? params.message.substring(0, 1000) : null,
        source: params.source ?? null,
        sourceId: params.sourceId ?? null,
        tenantId: params.tenantId ?? null,
        actionRoute,
        readAt: null,
      });

      await this.repo.save(notification);
      this.logger.log(`[SuperAdminAlert] Criado: type=${params.type} severity=${params.severity}`);

      if (params.severity === 'critical' || params.severity === 'warning') {
        this.alertingService?.send({
          severity: params.severity,
          title: params.title.substring(0, 255),
          message: params.message?.substring(0, 400) ?? params.title.substring(0, 255),
          source: params.source ?? 'super_admin_alert',
          actionRoute: actionRoute ?? undefined,
          tenantId: params.tenantId ?? undefined,
        }).catch(() => {});
      }
    } catch (err: any) {
      this.logger.warn(`[SuperAdminAlert] Falha ao criar alerta (non-blocking): ${err.message}`);
    }
  }
}
