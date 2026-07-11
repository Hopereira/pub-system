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

    // ═══════════════════════════════════════════════════════════════════
    // ORDEM CRÍTICA: regras ESPECÍFICAS devem vir ANTES de fallbacks genéricos
    // ═══════════════════════════════════════════════════════════════════

    // ─── Rollback (específicos) ─────────────────────────────────────────
    if (s === 'rollback_failed' || s.includes('rollback_global_failed')) {
      return getRunbook('p0-rollback-failed');
    }
    if (s === 'rollback_executed' || s === 'rollback_global' || s === 'rollback') {
      return getRunbook('p0-rollback-executed');
    }

    // ─── Deploy (específicos) ─────────────────────────────────────────────
    if (s === 'deploy_failed' || s === 'deploy_pipeline' || s === 'github-actions' || s === 'deploy_fail') {
      return getRunbook('p1-deploy-failed');
    }

    // ─── Kill Switch / Emergency Flags (específico) ───────────────────────
    if (s === 'kill_switch' || s === 'emergency_flags' || s === 'kill_switch_changed') {
      return getRunbook('p1-kill-switch-changed');
    }

    // ─── Backup (ordem específica antes do fallback 'backup') ────────────
    // backup_inventory: registros históricos sem arquivo físico (não é emergência)
    if (s === 'backup_inventory' || s === 'backup_inventory_inconsistent') {
      return getRunbook('p2-backup-inventory-inconsistent');
    }
    // backup_restore_test: falha específica de restore
    if (s === 'backup_restore_test' || s === 'restore_test_failed' || s === 'restore_test_error') {
      return getRunbook('p1-backup-degraded');
    }
    // backup_scan e backup_monitor: monitoramento de saúde
    if (s === 'backup_scan' || s === 'backup_monitor' || s === 'backup_critical' || s === 'backup_degraded') {
      return getRunbook('p1-backup-degraded');
    }

    // ─── Smoke / Synthetic Check (específicos por tipo) ───────────────────
    // Smoke check de login → problema de autenticação
    if ((s === 'smoke_check' || s === 'synthetic_monitor') && (s.includes('login') || s.includes('auth'))) {
      return getRunbook('p0-login-down');
    }
    // Smoke check de pedidos → problema operacional
    if ((s === 'smoke_check' || s === 'synthetic_monitor') && (s.includes('pedido') || s.includes('order') || s.includes('comanda'))) {
      return getRunbook('p0-orders-down');
    }
    // Smoke check genérico de API/health → API global
    if (s === 'smoke_check' || s === 'smoke_failed' || s === 'synthetic_check' || s === 'synthetic_monitor') {
      return getRunbook('p0-global-api-down');
    }

    // ─── Redis / BullMQ ───────────────────────────────────────────────────
    if (s === 'redis' || s === 'bullmq' || s === 'redis_down' || s.includes('bull')) {
      return getRunbook('p1-redis-down');
    }

    // ─── Disco / Disk ─────────────────────────────────────────────────────
    if (s === 'disk' || s === 'disk_high' || s === 'disco' || s === 'storage_full') {
      return getRunbook('p1-disk-high');
    }

    // ─── Hard Delete de Tenant (específico antes do fallback tenant/api) ───
    if (
      s === 'tenant_hard_delete_failed' ||
      s === 'tenant_hard_delete_blocked' ||
      s === 'hard_delete_constraint_blocked' ||
      s === 'tenant_hard_delete' ||
      s.includes('tenant_hard_delete') ||
      s.includes('hard_delete') ||
      s.includes('hard-delete') ||
      s.includes('hard delete')
    ) {
      return getRunbook('p1-tenant-hard-delete');
    }

    // ─── Payment / Webhook ────────────────────────────────────────────────
    if (svc === 'payment' || s === 'payment_webhook' || s === 'webhook_failing') {
      return getRunbook('p1-payment-webhook-failing');
    }

    // ─── Frontend / Client Errors ─────────────────────────────────────────
    if (svc === 'frontend' || s === 'client_errors' || s === 'frontend_react' || s === 'react_errors') {
      return getRunbook('p1-frontend-react-errors');
    }

    // ─── WebSocket ────────────────────────────────────────────────────────
    if (svc === 'websocket' || s === 'websocket_down' || s === 'socket_io') {
      return getRunbook('p1-websocket-down');
    }

    // ─── Tenant específico ────────────────────────────────────────────────
    if (svc === 'tenant' || s === 'tenant_only' || s === 'tenant_isolated') {
      return getRunbook('p1-tenant-only');
    }

    // ─── FALLBACKS GENÉRICOS (últimos, com includes mais abrangentes) ──────

    // Fallback rollback (qualquer coisa com 'rollback' no nome)
    if (s.includes('rollback')) {
      return getRunbook('p0-rollback-executed');
    }

    // Fallback deploy
    if (s.includes('deploy')) {
      return getRunbook('p1-deploy-failed');
    }

    // Fallback backup (qualquer outra coisa de backup não capturada acima)
    if (svc === 'backup' || s.includes('backup')) {
      return getRunbook('p1-backup-degraded');
    }

    // Fallback login/auth
    if (s.includes('login') || s.includes('auth')) {
      return getRunbook('p0-login-down');
    }

    // Fallback pedidos/orders
    if (s.includes('pedido') || s.includes('comanda') || s.includes('order')) {
      return getRunbook('p0-orders-down');
    }

    // Fallback API genérico (último recurso)
    if (svc === 'api' || s.includes('api') || s.includes('health')) {
      return getRunbook('p0-global-api-down');
    }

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
