import { Injectable } from '@nestjs/common';
import { RunbookDefinition, RUNBOOKS, getRunbook } from './runbooks.registry';

@Injectable()
export class RunbooksService {
  findAll(): RunbookDefinition[] {
    return RUNBOOKS;
  }

  findBySlug(slug: string): RunbookDefinition | undefined {
    return getRunbook(slug);
  }

  recommend(params: {
    source?: string;
    service?: string;
    severity?: string;
  }): RunbookDefinition | undefined {
    const { source, service } = params;
    const s = (source ?? '').toLowerCase();
    const svc = (service ?? '').toLowerCase();

    if (s.includes('rollback_failed')) return getRunbook('p0-rollback-failed');
    if (s.includes('rollback_executed') || s.includes('rollback')) return getRunbook('p0-rollback-executed');
    if (s.includes('deploy_failed') || s.includes('smoke_failed')) return getRunbook('p1-deploy-failed');
    if (s.includes('kill_switch')) return getRunbook('p1-kill-switch-changed');
    if (svc === 'backup' || s.includes('backup')) return getRunbook('p1-backup-degraded');
    if (svc === 'payment' || s.includes('payment')) return getRunbook('p1-payment-webhook-failing');
    if (s.includes('redis') || s.includes('bullmq')) return getRunbook('p1-redis-down');
    if (s.includes('disk') || s.includes('disco')) return getRunbook('p1-disk-high');
    if (svc === 'frontend' || s.includes('frontend')) return getRunbook('p1-frontend-react-errors');
    if (svc === 'websocket' || s.includes('websocket') || s.includes('socket')) return getRunbook('p1-websocket-down');
    if (svc === 'tenant' || s.includes('tenant')) return getRunbook('p1-tenant-only');
    if (s.includes('/auth/login') || s.includes('auth_login') || s.includes('login')) return getRunbook('p0-login-down');
    if (s.includes('/pedidos') || s.includes('/comandas') || s.includes('orders')) return getRunbook('p0-orders-down');
    if (svc === 'api' || s.includes('api') || s.includes('health')) return getRunbook('p0-global-api-down');

    return undefined;
  }

  resolveSlugForAutoIncident(params: {
    source?: string;
    service?: string;
  }): { runbookSlug: string | null; recommendedAction: string | null } {
    const rb = this.recommend(params);
    if (!rb) return { runbookSlug: null, recommendedAction: null };

    const action = rb.recommendedActions[0] ?? null;
    return { runbookSlug: rb.slug, recommendedAction: action };
  }
}
