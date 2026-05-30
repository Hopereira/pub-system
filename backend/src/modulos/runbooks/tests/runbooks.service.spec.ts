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

    it('smoke_failed → p1-deploy-failed', () => {
      const rb = service.recommend({ source: 'smoke_failed' });
      expect(rb?.slug).toBe('p1-deploy-failed');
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
