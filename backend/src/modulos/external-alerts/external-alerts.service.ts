import { Injectable, Optional } from '@nestjs/common';
import { LoggerService } from '../../common/logger/logger.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { IncidentsService } from '../incidents/incidents.service';
import { SuperAdminAlertService, SuperAdminAlertType } from '../support/super-admin-alert.service';
import { RunbooksService } from '../runbooks/runbooks.service';
import {
  GithubActionsWebhookDto,
  SentryWebhookDto,
  UptimeWebhookDto,
  SyntheticWebhookDto,
} from './dto/external-alerts.dto';

const SAFE_TEXT_RE = /[<>"'`;]/g;

function sanitize(s?: string | null): string {
  if (!s) return '';
  return s.replace(SAFE_TEXT_RE, '').slice(0, 256);
}

function safeCommit(s?: string | null): string | undefined {
  if (!s) return undefined;
  return s.replace(/[^a-f0-9]/gi, '').slice(0, 40) || undefined;
}

// ─── Mapeamento de rotas Sentry → ImpactScope + runbook ──────────────────────

function resolveSentryImpact(culprit?: string, url?: string): {
  service: 'api' | 'frontend' | 'database' | 'unknown';
  source: string;
} {
  const ctx = ((culprit ?? '') + ' ' + (url ?? '')).toLowerCase();
  if (ctx.includes('/auth/login') || ctx.includes('login')) return { service: 'frontend', source: '/auth/login' };
  if (ctx.includes('/pedidos') || ctx.includes('/comandas') || ctx.includes('orders')) return { service: 'api', source: '/pedidos' };
  if (ctx.includes('/super-admin')) return { service: 'frontend', source: '/super-admin' };
  if (ctx.includes('500') || ctx.includes('5xx')) return { service: 'api', source: 'backend-5xx' };
  return { service: 'frontend', source: culprit ?? url ?? 'sentry' };
}

// ─── Mapeamento de monitor uptime → ImpactScope ──────────────────────────────

function resolveUptimeImpact(monitor: string, url?: string): {
  service: 'api' | 'frontend' | 'unknown';
  source: string;
} {
  const ctx = (monitor + ' ' + (url ?? '')).toLowerCase();
  if (ctx.includes('/health/ready') || ctx.includes('ready')) return { service: 'api', source: '/health/ready' };
  if (ctx.includes('/health')) return { service: 'api', source: '/health' };
  if (ctx.includes('login')) return { service: 'frontend', source: '/auth/login' };
  if (ctx.includes('demo') || ctx.includes('frontend')) return { service: 'frontend', source: 'uptime-monitor' };
  return { service: 'api', source: monitor };
}

// ─── Mapeamento de synthetic check → severity/service/source ─────────────────

const SYNTHETIC_MAP: Record<string, { severity: string; service: 'api' | 'frontend'; source: string }> = {
  'super-admin-login':   { severity: 'critical', service: 'frontend', source: '/auth/login' },
  'tenant-admin-login':  { severity: 'critical', service: 'frontend', source: '/auth/login' },
  'orders-read':         { severity: 'high',     service: 'api',      source: '/pedidos' },
  'products-read':       { severity: 'high',     service: 'api',      source: '/products' },
  'tenant-isolation':    { severity: 'critical', service: 'api',      source: 'tenant-isolation' },
};

@Injectable()
export class ExternalAlertsService {
  constructor(
    private readonly logger: LoggerService,
    private readonly auditService: AuditService,
    @Optional() private readonly incidentsService?: IncidentsService,
    @Optional() private readonly alertService?: SuperAdminAlertService,
    @Optional() private readonly runbooksService?: RunbooksService,
  ) {}

  // ─── GitHub Actions ─────────────────────────────────────────────────────────

  async handleGithubActions(dto: GithubActionsWebhookDto): Promise<void> {
    try {
      const commit = safeCommit(dto.commit);
      const branch = sanitize(dto.branch);
      const runId = sanitize(dto.runId);

      const meta: Record<string, unknown> = {
        source: 'github-actions',
        runId,
        commit,
        branch,
        workflow: sanitize(dto.workflow),
        deployStrategy: sanitize(dto.deployStrategy),
        activeColorBefore: sanitize(dto.activeColorBefore),
        activeColorAfter: sanitize(dto.activeColorAfter),
      };

      if (dto.event === 'deploy_started') {
        await this.auditService.log({
          action: AuditAction.DEPLOY_EXECUTED,
          entityName: 'Deploy',
          description: `Deploy iniciado: branch ${branch} (commit: ${commit ?? 'unknown'})`,
          severity: 'info',
          source: 'github-actions',
          newData: meta,
        });
        this.logger.log(`[ExternalAlerts] deploy_started: ${commit} @ ${branch}`, 'ExternalAlertsService');
        return;
      }

      if (dto.event === 'deploy_succeeded') {
        await this.auditService.log({
          action: AuditAction.DEPLOY_EXECUTED,
          entityName: 'Deploy',
          description: `Deploy concluído: ${sanitize(dto.activeColorBefore)} → ${sanitize(dto.activeColorAfter)} (commit: ${commit ?? 'unknown'})`,
          severity: 'info',
          source: 'github-actions',
          newData: meta,
        });
        this.logger.log(`[ExternalAlerts] deploy_succeeded: ${commit}`, 'ExternalAlertsService');
        return;
      }

      if (dto.event === 'deploy_failed') {
        await this.auditService.log({
          action: AuditAction.DEPLOY_FAILED,
          entityName: 'Deploy',
          description: `Deploy falhou: commit ${commit ?? 'unknown'} na cor ${sanitize(dto.activeColorAfter)}`,
          severity: 'error',
          source: 'github-actions',
          newData: meta,
        });

        const { runbookSlug, recommendedAction } = this.runbooksService?.resolveSlugForAutoIncident({
          source: 'deploy_fail',
          service: 'api',
        }) ?? { runbookSlug: undefined, recommendedAction: undefined };

        await this.incidentsService?.autoCreateOrUpdate({
          title: `Deploy falhou — branch ${branch}`,
          description: `Commit ${commit ?? 'unknown'} falhou no GitHub Actions. Verificar logs da run ${runId}.`,
          severity: 'high',
          service: 'api',
          source: 'github-actions',
          sourceId: runId,
          impactScope: 'DEPLOY_RELATED',
          activeCommit: commit,
          activeColor: sanitize(dto.activeColorAfter),
          runbookSlug,
          recommendedAction,
          metadata: meta,
        });

        await this.alertService?.alert({
          type: 'deploy_failed',
          severity: 'warning',
          title: `Deploy falhou — ${branch}`,
          message: `Commit ${commit ?? 'unknown'} falhou no CI/CD. Run: ${runId}`,
          source: 'github-actions',
          sourceId: runId,
        });

        return;
      }

      if (dto.event === 'rollback_executed') {
        await this.auditService.log({
          action: AuditAction.ROLLBACK_EXECUTED,
          entityName: 'Deploy',
          description: `Rollback executado via GitHub Actions: ${sanitize(dto.activeColorBefore)} → ${sanitize(dto.activeColorAfter)}`,
          severity: 'warning',
          source: 'github-actions',
          newData: meta,
        });

        const { runbookSlug, recommendedAction } = this.runbooksService?.resolveSlugForAutoIncident({
          source: 'rollback',
          service: 'api',
        }) ?? { runbookSlug: undefined, recommendedAction: undefined };

        await this.incidentsService?.autoCreateOrUpdate({
          title: `Rollback executado — branch ${branch}`,
          description: `Rollback de ${sanitize(dto.activeColorBefore)} para ${sanitize(dto.activeColorAfter)} via CI/CD.`,
          severity: 'critical',
          service: 'api',
          source: 'github-actions',
          sourceId: runId,
          impactScope: 'DEPLOY_RELATED',
          activeCommit: commit,
          activeColor: sanitize(dto.activeColorAfter),
          runbookSlug,
          recommendedAction,
          metadata: meta,
        });

        await this.alertService?.alert({
          type: 'rollback_executed',
          severity: 'critical',
          title: `Rollback executado — ${branch}`,
          message: `Rollback de ${sanitize(dto.activeColorBefore)} para ${sanitize(dto.activeColorAfter)}.`,
          source: 'github-actions',
          sourceId: runId,
        });
      }
    } catch (err: any) {
      this.logger.error(`[ExternalAlerts] github-actions error: ${err?.message}`, err?.stack, 'ExternalAlertsService');
    }
  }

  // ─── Sentry ─────────────────────────────────────────────────────────────────

  async handleSentry(dto: SentryWebhookDto): Promise<void> {
    try {
      const title = sanitize(dto.title);
      const culprit = sanitize(dto.culprit);
      const release = sanitize(dto.release);
      const environment = sanitize(dto.environment);
      const message = sanitize(dto.message);

      const { service, source } = resolveSentryImpact(culprit, dto.url);
      const impactScope = this.incidentsService?.resolveImpactScope({ source, service }) ?? 'FRONTEND_ONLY';

      const { runbookSlug, recommendedAction } = this.runbooksService?.resolveSlugForAutoIncident({ source, service }) ?? {};

      const severity = dto.level === 'fatal' || dto.level === 'error'
        ? (source.includes('/auth/login') ? 'critical' : 'high')
        : 'medium';

      const meta: Record<string, unknown> = {
        source: 'sentry',
        culprit,
        environment,
        release,
        count: dto.count,
        webUrl: sanitize(dto.webUrl),
      };

      await this.auditService.log({
        action: AuditAction.DEPLOY_FAILED,
        entityName: 'SentryEvent',
        description: `Sentry: ${title} (${culprit || source})`,
        severity: severity === 'critical' ? 'error' : 'warning',
        source: 'sentry',
        newData: meta,
      });

      await this.incidentsService?.autoCreateOrUpdate({
        title: title || `Erro Sentry: ${culprit || source}`,
        description: message ? `${message} (via Sentry)` : `Erro detectado pelo Sentry em ${culprit || source}`,
        severity: severity as any,
        service,
        source: 'sentry',
        sourceId: culprit || title,
        impactScope,
        affectedRoutes: source ? [source] : undefined,
        firstSeenRelease: release || undefined,
        runbookSlug,
        recommendedAction,
        metadata: meta,
      });

      if (severity === 'critical' || severity === 'high') {
        await this.alertService?.alert({
          type: 'sentry_error',
          severity: severity === 'critical' ? 'critical' : 'warning',
          title: `Sentry: ${title || culprit}`,
          message: `Erro em ${culprit || source} (env: ${environment || 'unknown'})`,
          source: 'sentry',
          sourceId: culprit || title,
        });
      }

      this.logger.log(`[ExternalAlerts] sentry: ${title} — ${impactScope}`, 'ExternalAlertsService');
    } catch (err: any) {
      this.logger.error(`[ExternalAlerts] sentry error: ${err?.message}`, err?.stack, 'ExternalAlertsService');
    }
  }

  // ─── Uptime ──────────────────────────────────────────────────────────────────

  async handleUptime(dto: UptimeWebhookDto): Promise<void> {
    try {
      const monitor = sanitize(dto.monitor);
      const url = sanitize(dto.url);
      const reason = sanitize(dto.reason);

      const { service, source } = resolveUptimeImpact(monitor, url);
      const impactScope = this.incidentsService?.resolveImpactScope({ source, service }) ?? 'GLOBAL';
      const severity = impactScope === 'INFRASTRUCTURE' ? 'high' : 'critical';

      const meta: Record<string, unknown> = {
        source: 'uptime-monitor',
        monitor,
        url,
        statusCode: dto.statusCode,
        durationMs: dto.durationMs,
        checkedAt: dto.checkedAt,
      };

      if (dto.status === 'down' || dto.status === 'degraded') {
        await this.auditService.log({
          action: AuditAction.SMOKE_FAILED,
          entityName: 'UptimeMonitor',
          description: `Monitor externo detectou queda: ${monitor} (${url || source}) — ${reason || dto.status}`,
          severity: 'error',
          source: 'uptime-monitor',
          newData: meta,
        });

        const { runbookSlug, recommendedAction } = this.runbooksService?.resolveSlugForAutoIncident({ source, service }) ?? {};

        await this.incidentsService?.autoCreateOrUpdate({
          title: `Monitor externo: ${monitor} está ${dto.status === 'degraded' ? 'degradado' : 'fora do ar'}`,
          description: `URL: ${url || source}. Status HTTP: ${dto.statusCode ?? 'N/A'}. Tempo: ${dto.durationMs ? dto.durationMs + 'ms' : 'N/A'}`,
          severity: severity as any,
          service,
          source: 'uptime-monitor',
          sourceId: monitor,
          impactScope,
          runbookSlug,
          recommendedAction,
          metadata: meta,
        });

        await this.alertService?.alert({
          type: 'uptime_down',
          severity: severity === 'critical' ? 'critical' : 'warning',
          title: `Monitor externo: ${monitor} fora do ar`,
          message: `${url || source} retornou ${dto.statusCode ?? 'timeout'} (${dto.durationMs ? dto.durationMs + 'ms' : ''})`,
          source: 'uptime-monitor',
          sourceId: monitor,
        });

        this.logger.warn(`[ExternalAlerts] uptime down: ${monitor}`, 'ExternalAlertsService');
      } else if (dto.status === 'up') {
        await this.auditService.log({
          action: AuditAction.SMOKE_PASSED,
          entityName: 'UptimeMonitor',
          description: `Monitor externo: ${monitor} recuperado`,
          severity: 'info',
          source: 'uptime-monitor',
          newData: meta,
        });

        await this.incidentsService?.addEventToOpenIncidentBySource(
          'uptime-monitor',
          monitor,
          'auto_recovered',
          `Monitor externo ${monitor} reporta recuperação. URL: ${url || source}`,
        );

        this.logger.log(`[ExternalAlerts] uptime recovered: ${monitor}`, 'ExternalAlertsService');
      }
    } catch (err: any) {
      this.logger.error(`[ExternalAlerts] uptime error: ${err?.message}`, err?.stack, 'ExternalAlertsService');
    }
  }

  // ─── Synthetic ───────────────────────────────────────────────────────────────

  async handleSynthetic(dto: SyntheticWebhookDto): Promise<void> {
    try {
      const check = dto.check;
      const route = sanitize(dto.route);
      const error = sanitize(dto.error);
      const tenantSlug = sanitize(dto.tenantSlug);

      const mapping = SYNTHETIC_MAP[check];
      if (!mapping) return;

      const { service, source, severity } = mapping;
      const impactScope = this.incidentsService?.resolveImpactScope({ source, service }) ?? 'GLOBAL';

      const meta: Record<string, unknown> = {
        source: 'synthetic-monitor',
        check,
        route,
        error,
        tenantSlug,
      };

      if (dto.status === 'failed') {
        await this.auditService.log({
          action: AuditAction.SMOKE_FAILED,
          entityName: 'SyntheticMonitor',
          description: `Synthetic check falhou: ${check} — ${error || 'sem detalhes'}`,
          severity: 'error',
          source: 'synthetic-monitor',
          newData: meta,
        });

        const { runbookSlug, recommendedAction } = this.runbooksService?.resolveSlugForAutoIncident({ source, service }) ?? {};

        await this.incidentsService?.autoCreateOrUpdate({
          title: `Synthetic check falhou: ${check}`,
          description: `Rota ${route || source} falhou no monitor sintético${tenantSlug ? ` (tenant: ${tenantSlug})` : ''}. Erro: ${error || 'timeout/sem resposta'}`,
          severity: severity as any,
          service,
          source: 'synthetic-monitor',
          sourceId: check,
          impactScope,
          affectedRoutes: route ? [route] : [source],
          runbookSlug,
          recommendedAction,
          metadata: meta,
        });

        await this.alertService?.alert({
          type: 'synthetic_failed',
          severity: severity === 'critical' ? 'critical' : 'warning',
          title: `Synthetic check falhou: ${check}`,
          message: `${route || source} — ${error || 'timeout'}${tenantSlug ? ` (tenant: ${tenantSlug})` : ''}`,
          source: 'synthetic-monitor',
          sourceId: check,
        });

        this.logger.warn(`[ExternalAlerts] synthetic failed: ${check}`, 'ExternalAlertsService');
      } else if (dto.status === 'passed') {
        await this.incidentsService?.addEventToOpenIncidentBySource(
          'synthetic-monitor',
          check,
          'auto_recovered',
          `Synthetic check ${check} passou novamente.`,
        );

        this.logger.log(`[ExternalAlerts] synthetic passed: ${check}`, 'ExternalAlertsService');
      }
    } catch (err: any) {
      this.logger.error(`[ExternalAlerts] synthetic error: ${err?.message}`, err?.stack, 'ExternalAlertsService');
    }
  }
}
