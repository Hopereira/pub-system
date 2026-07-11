import { Test, TestingModule } from '@nestjs/testing';
import { RunbooksService } from '../runbooks.service';
import { RUNBOOKS } from '../runbooks.registry';

describe('RunbooksService', () => {
  let service: RunbooksService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [RunbooksService],
    }).compile();
    service = module.get<RunbooksService>(RunbooksService);
  });

  describe('findAll', () => {
    it('retorna todos os runbooks', () => {
      const result = service.findAll();
      expect(result).toHaveLength(RUNBOOKS.length);
      expect(result.length).toBeGreaterThanOrEqual(14);
    });

    it('cada runbook tem slug, title, severity, category', () => {
      service.findAll().forEach((rb) => {
        expect(rb.slug).toBeTruthy();
        expect(rb.title).toBeTruthy();
        expect(['P0', 'P1', 'P2', 'P3']).toContain(rb.severity);
        expect(rb.category).toBeTruthy();
      });
    });

    it('todos os slugs são únicos', () => {
      const slugs = RUNBOOKS.map((rb) => rb.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    });
  });

  describe('findBySlug', () => {
    it('retorna runbook por slug existente', () => {
      const rb = service.findBySlug('p0-global-api-down');
      expect(rb).toBeDefined();
      expect(rb!.slug).toBe('p0-global-api-down');
      expect(rb!.severity).toBe('P0');
    });

    it('retorna undefined para slug inexistente', () => {
      expect(service.findBySlug('slug-que-nao-existe')).toBeUndefined();
    });

    it('retorna p0-rollback-executed', () => {
      const rb = service.findBySlug('p0-rollback-executed');
      expect(rb).toBeDefined();
      expect(rb!.category).toBe('DEPLOY');
    });

    it('retorna p1-deploy-failed', () => {
      const rb = service.findBySlug('p1-deploy-failed');
      expect(rb).toBeDefined();
      expect(rb!.severity).toBe('P1');
    });

    it('retorna p1-tenant-hard-delete com conteúdo seguro', () => {
      const rb = service.findBySlug('p1-tenant-hard-delete');
      expect(rb).toBeDefined();
      expect(rb!.slug).toBe('p1-tenant-hard-delete');
      expect(rb!.title).toBe('Hard Delete de Tenant  Operação Irreversível');
      expect(rb!.severity).toBe('P1');
      expect(rb!.category).toBe('TENANT');
      expect(rb!.docsPath).toBe('docs/operations/tenant-hard-delete-runbook.md');
      expect(rb!.symptoms.length).toBeGreaterThan(0);
      expect(rb!.firstChecks.length).toBeGreaterThan(0);
      expect(rb!.recommendedActions.length).toBeGreaterThan(0);
      expect(rb!.escalation.length).toBeGreaterThan(0);
      expect(rb!.safeCommands ?? []).toHaveLength(0);
    });

    it('runbook de hard delete não contém comandos destrutivos', () => {
      const rb = service.findBySlug('p1-tenant-hard-delete');
      expect(rb).toBeDefined();
      const commands = (rb!.safeCommands ?? []).map((cmd) => cmd.command).join('\n');
      expect(commands).not.toMatch(/curl\s+-X\s+DELETE/i);
      expect(commands).not.toMatch(/DELETE\s+FROM/i);
      expect(commands).not.toMatch(/\bDROP\b/i);
      expect(commands).not.toMatch(/\bTRUNCATE\b/i);
      expect(commands).not.toMatch(/rm\s+-rf/i);
      expect(commands).not.toMatch(/docker\s+rm/i);
      expect(commands).not.toMatch(/\bdropdb\b/i);
    });

    it('runbook de hard delete cobre conteúdo mínimo operacional', () => {
      const rb = service.findBySlug('p1-tenant-hard-delete');
      expect(rb).toBeDefined();
      const text = [
        rb!.title,
        ...rb!.symptoms,
        ...rb!.firstChecks,
        ...rb!.recommendedActions,
        ...rb!.escalation,
      ].join(' ').toLowerCase();

      for (const term of [
        'irreversível',
        'backup',
        'restore',
        'storage',
        'autorização',
        '409',
        '500',
        'auditoria',
        'health',
      ]) {
        expect(text).toContain(term);
      }
    });
  });

  describe('recommend', () => {
    it('deploy_failed → p1-deploy-failed', () => {
      const rb = service.recommend({ source: 'deploy_failed' });
      expect(rb?.slug).toBe('p1-deploy-failed');
    });

    it('rollback_executed → p0-rollback-executed', () => {
      const rb = service.recommend({ source: 'rollback_executed' });
      expect(rb?.slug).toBe('p0-rollback-executed');
    });

    it('rollback_failed → p0-rollback-failed', () => {
      const rb = service.recommend({ source: 'rollback_failed' });
      expect(rb?.slug).toBe('p0-rollback-failed');
    });

    it('smoke_failed → p0-global-api-down (contextual: falha de health/smoke)', () => {
      const rb = service.recommend({ source: 'smoke_failed' });
      expect(rb?.slug).toBe('p0-global-api-down');
    });

    it('service=backup → p1-backup-degraded', () => {
      const rb = service.recommend({ service: 'backup' });
      expect(rb?.slug).toBe('p1-backup-degraded');
    });

    it('service=payment → p1-payment-webhook-failing', () => {
      const rb = service.recommend({ service: 'payment' });
      expect(rb?.slug).toBe('p1-payment-webhook-failing');
    });

    it('source=redis → p1-redis-down', () => {
      const rb = service.recommend({ source: 'redis' });
      expect(rb?.slug).toBe('p1-redis-down');
    });

    it('source=disk → p1-disk-high', () => {
      const rb = service.recommend({ source: 'disk' });
      expect(rb?.slug).toBe('p1-disk-high');
    });

    it('service=websocket → p1-websocket-down', () => {
      const rb = service.recommend({ service: 'websocket' });
      expect(rb?.slug).toBe('p1-websocket-down');
    });

    it('source=kill_switch → p1-kill-switch-changed', () => {
      const rb = service.recommend({ source: 'kill_switch_changed' });
      expect(rb?.slug).toBe('p1-kill-switch-changed');
    });

    it('TENANT_HARD_DELETE_FAILED → p1-tenant-hard-delete', () => {
      const rb = service.recommend({ source: 'TENANT_HARD_DELETE_FAILED', service: 'tenant' });
      expect(rb?.slug).toBe('p1-tenant-hard-delete');
    });

    it('HARD_DELETE_CONSTRAINT_BLOCKED → p1-tenant-hard-delete', () => {
      const rb = service.recommend({ source: 'HARD_DELETE_CONSTRAINT_BLOCKED', service: 'api' });
      expect(rb?.slug).toBe('p1-tenant-hard-delete');
    });

    it('source=/auth/login → p0-login-down', () => {
      const rb = service.recommend({ source: '/auth/login' });
      expect(rb?.slug).toBe('p0-login-down');
    });

    it('source=orders → p0-orders-down', () => {
      const rb = service.recommend({ source: 'orders' });
      expect(rb?.slug).toBe('p0-orders-down');
    });

    it('service=frontend → p1-frontend-react-errors', () => {
      const rb = service.recommend({ service: 'frontend' });
      expect(rb?.slug).toBe('p1-frontend-react-errors');
    });

    it('service=tenant → p1-tenant-only', () => {
      const rb = service.recommend({ service: 'tenant' });
      expect(rb?.slug).toBe('p1-tenant-only');
    });

    // ─── Testes ZD5.2: mapeamentos específicos ────────────────────────────

    it('backup_inventory → p2-backup-inventory-inconsistent (específico antes do fallback)', () => {
      const rb = service.recommend({ source: 'backup_inventory' });
      expect(rb?.slug).toBe('p2-backup-inventory-inconsistent');
      expect(rb?.severity).toBe('P2');
    });

    it('backup_inventory_inconsistent → p2-backup-inventory-inconsistent', () => {
      const rb = service.recommend({ source: 'backup_inventory_inconsistent' });
      expect(rb?.slug).toBe('p2-backup-inventory-inconsistent');
    });

    it('backup_scan → p1-backup-degraded (não p2)', () => {
      const rb = service.recommend({ source: 'backup_scan' });
      expect(rb?.slug).toBe('p1-backup-degraded');
    });

    it('backup_restore_test → p1-backup-degraded (falha de restore)', () => {
      const rb = service.recommend({ source: 'backup_restore_test' });
      expect(rb?.slug).toBe('p1-backup-degraded');
    });

    it('restore_test_failed → p1-backup-degraded', () => {
      const rb = service.recommend({ source: 'restore_test_failed' });
      expect(rb?.slug).toBe('p1-backup-degraded');
    });

    it('deploy_pipeline → p1-deploy-failed (específico)', () => {
      const rb = service.recommend({ source: 'deploy_pipeline' });
      expect(rb?.slug).toBe('p1-deploy-failed');
    });

    it('github-actions → p1-deploy-failed (específico)', () => {
      const rb = service.recommend({ source: 'github-actions' });
      expect(rb?.slug).toBe('p1-deploy-failed');
    });

    it('deploy_fail → p1-deploy-failed', () => {
      const rb = service.recommend({ source: 'deploy_fail' });
      expect(rb?.slug).toBe('p1-deploy-failed');
    });

    it('rollback_global → p0-rollback-executed (específico)', () => {
      const rb = service.recommend({ source: 'rollback_global' });
      expect(rb?.slug).toBe('p0-rollback-executed');
    });

    it('rollback_global_failed → p0-rollback-failed (específico)', () => {
      const rb = service.recommend({ source: 'rollback_global_failed' });
      expect(rb?.slug).toBe('p0-rollback-failed');
    });

    it('emergency_flags → p1-kill-switch-changed (específico)', () => {
      const rb = service.recommend({ source: 'emergency_flags' });
      expect(rb?.slug).toBe('p1-kill-switch-changed');
    });

    it('smoke_check genérico → p0-global-api-down (fallback)', () => {
      const rb = service.recommend({ source: 'smoke_check' });
      expect(rb?.slug).toBe('p0-global-api-down');
    });

    it('smoke_failed → p0-global-api-down', () => {
      const rb = service.recommend({ source: 'smoke_failed' });
      expect(rb?.slug).toBe('p0-global-api-down');
    });

    it('synthetic_monitor → p0-global-api-down (quando não há especialização)', () => {
      const rb = service.recommend({ source: 'synthetic_monitor' });
      expect(rb?.slug).toBe('p0-global-api-down');
    });

    it('client_errors + service=frontend → p1-frontend-react-errors', () => {
      const rb = service.recommend({ source: 'client_errors', service: 'frontend' });
      expect(rb?.slug).toBe('p1-frontend-react-errors');
    });

    it('source desconhecido → undefined (não quebra)', () => {
      const rb = service.recommend({ source: 'source_desconhecido_xyz' });
      expect(rb).toBeUndefined();
    });

    it('source e service vazios → undefined', () => {
      const rb = service.recommend({ source: '', service: '' });
      expect(rb).toBeUndefined();
    });
  });

  describe('resolveSlugForAutoIncident', () => {
    it('deploy_failed → runbookSlug + recommendedAction', () => {
      const result = service.resolveSlugForAutoIncident({ source: 'deploy_failed' });
      expect(result.runbookSlug).toBe('p1-deploy-failed');
      expect(result.recommendedAction).toBeTruthy();
    });

    it('rollback_executed → p0-rollback-executed', () => {
      const result = service.resolveSlugForAutoIncident({ source: 'rollback_executed' });
      expect(result.runbookSlug).toBe('p0-rollback-executed');
    });

    it('rollback_failed → p0-rollback-failed', () => {
      const result = service.resolveSlugForAutoIncident({ source: 'rollback_failed' });
      expect(result.runbookSlug).toBe('p0-rollback-failed');
    });

    it('sem mapeamento → runbookSlug null', () => {
      const result = service.resolveSlugForAutoIncident({ source: 'desconhecido', service: 'unknown' });
      expect(result.runbookSlug).toBeNull();
      expect(result.recommendedAction).toBeNull();
    });
  });
});
