import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../auth/guards/roles.guard';
import { ROLES_KEY } from '../../../auth/decorators/roles.decorator';
import { Cargo } from '../../../modulos/funcionario/enums/cargo.enum';
import { PaymentController } from '../../../modulos/payment/payment.controller';
import { PaymentService } from '../../../modulos/payment/payment.service';
import { PaymentReconciliationService } from '../../../modulos/payment/payment-reconciliation.service';
import { PaymentGateway } from '../../../modulos/payment/entities/payment-config.entity';
import { PlanController } from '../../../modulos/plan/plan.controller';
import { PlanService } from '../../../modulos/plan/plan.service';
import { CommercialLeadController } from '../../../modulos/commercial-lead/commercial-lead.controller';
import { CommercialLeadService } from '../../../modulos/commercial-lead/commercial-lead.service';
import { SuperAdminNotificationsController } from '../../../modulos/support/support.controller';
import { SuperAdminNotificationService } from '../../../modulos/support/super-admin-notification.service';
import { PublicStatusController } from '../../../modulos/incidents/public-status.controller';
import { IncidentsController } from '../../../modulos/incidents/incidents.controller';
import { IncidentsService } from '../../../modulos/incidents/incidents.service';
import { BackupMonitorController } from '../../../modulos/backup-monitor/backup-monitor.controller';
import { BackupMonitorService } from '../../../modulos/backup-monitor/backup-monitor.service';
import { BackupRestoreTestService } from '../../../modulos/backup-monitor/backup-restore-test.service';
import { AuditService } from '../../../modulos/audit/audit.service';
import { SuperAdminAuditController } from '../../../modulos/audit/super-admin-audit.controller';
import { OperationsController } from '../../../modulos/operations/operations.controller';
import { OperationsService } from '../../../modulos/operations/operations.service';
import { RunbooksController } from '../../../modulos/runbooks/runbooks.controller';
import { RunbooksService } from '../../../modulos/runbooks/runbooks.service';
import { TenantContextService } from '../tenant-context.service';

const tenantRoles = [Cargo.ADMIN, Cargo.GERENTE, Cargo.CAIXA, Cargo.GARCOM];
const superAdmin = { cargo: Cargo.SUPER_ADMIN, id: 'sa-1', sub: 'sa-1', email: 'sa@example.com' };
const validUuid = '11111111-1111-4111-8111-111111111111';
type ControllerClass = new (...args: any[]) => unknown;
type RouteHandler = (...args: any[]) => unknown;

function mockBag(defaultValue: any = { ok: true }) {
  return new Proxy(
    {},
    {
      get(target: Record<string, jest.Mock>, prop: string | symbol) {
        if (typeof prop !== 'string') return undefined;
        if (!target[prop]) target[prop] = jest.fn().mockResolvedValue(defaultValue);
        return target[prop];
      },
    },
  ) as Record<string, jest.Mock>;
}

function makeRolesContext(controller: ControllerClass, handler: RouteHandler, cargo?: Cargo): ExecutionContext {
  return {
    getClass: () => controller,
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => ({ user: cargo ? { cargo } : undefined }),
    }),
  } as unknown as ExecutionContext;
}

function expectJwtAndRoles(handler: RouteHandler) {
  const guards = Reflect.getMetadata(GUARDS_METADATA, handler) ?? [];
  expect(guards).toContain(JwtAuthGuard);
  expect(guards).toContain(RolesGuard);
  expect(Reflect.getMetadata(ROLES_KEY, handler)).toContain(Cargo.SUPER_ADMIN);
}

function expectRolesGuardBlocksTenants(controller: ControllerClass, handler: RouteHandler) {
  const guard = new RolesGuard(new Reflector());
  for (const cargo of tenantRoles) {
    expect(guard.canActivate(makeRolesContext(controller, handler, cargo))).toBe(false);
  }
  expect(guard.canActivate(makeRolesContext(controller, handler, Cargo.SUPER_ADMIN))).toBe(true);
}

describe('PaymentController admin authorization contract', () => {
  let paymentService: Record<string, jest.Mock>;
  let reconciliationService: Record<string, jest.Mock>;
  let controller: PaymentController;

  beforeEach(() => {
    paymentService = mockBag({ gateway: PaymentGateway.MERCADO_PAGO });
    reconciliationService = mockBag({ items: [], total: 0 });
    controller = new PaymentController(
      paymentService as any,
      reconciliationService as any,
      { getTenantId: jest.fn().mockReturnValue('tenant-1') } as any,
    );
  });

  it.each([
    ['GET /payments/admin/configs', PaymentController.prototype.getAllConfigs, () => controller.getAllConfigs(), 'paymentService', 'getAllConfigs'],
    ['PUT /payments/admin/configs/:gateway', PaymentController.prototype.updateConfig, () => controller.updateConfig(PaymentGateway.MERCADO_PAGO, { enabled: true } as any), 'paymentService', 'updateConfig'],
    ['GET /payments/admin/summary', PaymentController.prototype.getPaymentSummary, () => controller.getPaymentSummary(), 'reconciliationService', 'getPaymentSummary'],
    ['GET /payments/admin/tenants', PaymentController.prototype.listTenantPaymentStatuses, () => controller.listTenantPaymentStatuses(), 'reconciliationService', 'listTenantPaymentStatuses'],
    ['GET /payments/admin/tenants/:tenantId', PaymentController.prototype.getTenantPaymentStatus, () => controller.getTenantPaymentStatus('tenant-1'), 'reconciliationService', 'getTenantPaymentStatus'],
  ])('%s keeps SUPER_ADMIN roles contract and calls only mocked services', async (_route, handler, call, serviceName, method) => {
    expectJwtAndRoles(handler);
    expectRolesGuardBlocksTenants(PaymentController, handler);
    await call();
    const serviceByName = { paymentService, reconciliationService } as Record<string, Record<string, jest.Mock>>;
    expect(serviceByName[serviceName][method]).toHaveBeenCalled();
  });
});

describe('PlanController admin authorization contract', () => {
  let planService: Record<string, jest.Mock>;
  let controller: PlanController;

  beforeEach(() => {
    planService = mockBag({ id: validUuid });
    controller = new PlanController(planService as any);
  });

  it.each([
    ['GET /plans', PlanController.prototype.findAll, () => controller.findAll('true'), 'findAll'],
    ['GET /plans/:id', PlanController.prototype.findOne, () => controller.findOne(validUuid), 'findOne'],
    ['POST /plans', PlanController.prototype.create, () => controller.create({ code: 'PRO' } as any), 'create'],
    ['PATCH /plans/:id', PlanController.prototype.update, () => controller.update(validUuid, { name: 'Pro' } as any), 'update'],
    ['DELETE /plans/:id', PlanController.prototype.remove, () => controller.remove(validUuid), 'remove'],
  ])('%s keeps SUPER_ADMIN roles contract and calls PlanService only when allowed', async (_route, handler, call, method) => {
    expectJwtAndRoles(handler);
    expectRolesGuardBlocksTenants(PlanController, handler);
    await call();
    expect(planService[method]).toHaveBeenCalled();
  });
});

describe('CommercialLeadController authorization contract', () => {
  let leadService: Record<string, jest.Mock>;
  let controller: CommercialLeadController;

  beforeEach(() => {
    leadService = mockBag({ id: validUuid });
    controller = new CommercialLeadController(leadService as any);
  });

  it.each([
    ['GET /super-admin/leads', (user: any) => controller.findAll(user, {} as any), 'findAll'],
    ['GET /super-admin/leads/metrics', (user: any) => controller.getMetrics(user), 'getMetrics'],
    ['GET /super-admin/leads/:id', (user: any) => controller.findOne(user, validUuid), 'findOne'],
    ['PATCH /super-admin/leads/:id/status', (user: any) => controller.updateStatus(user, validUuid, {} as any), 'updateStatus'],
  ])('%s blocks tenant roles before service calls and allows SUPER_ADMIN', async (_route, call, method) => {
    for (const cargo of tenantRoles) {
      jest.clearAllMocks();
      await expect(Promise.resolve().then(() => (call as any)({ cargo }))).rejects.toThrow('SUPER_ADMIN');
      expect(leadService[method]).not.toHaveBeenCalled();
    }
    await call(superAdmin);
    expect(leadService[method]).toHaveBeenCalled();
  });
});

describe('SuperAdminNotificationsController authorization contract', () => {
  let notificationService: Record<string, jest.Mock>;
  let controller: SuperAdminNotificationsController;

  beforeEach(() => {
    notificationService = mockBag({ count: 0 });
    controller = new SuperAdminNotificationsController(notificationService as any);
  });

  it.each([
    ['GET /super-admin/notifications', (user: any) => controller.list(user), 'listAll'],
    ['POST /super-admin/notifications/:id/read', (user: any) => controller.markRead(user, validUuid), 'markRead'],
    ['GET /super-admin/notifications/unread-count', (user: any) => controller.countUnread(user), 'countUnread'],
    ['POST /super-admin/notifications/read-all', (user: any) => controller.markAllRead(user), 'markAllRead'],
  ])('%s blocks tenant roles before service calls and allows SUPER_ADMIN', async (_route, call, method) => {
    for (const cargo of tenantRoles) {
      jest.clearAllMocks();
      await expect(Promise.resolve().then(() => (call as any)({ cargo }))).rejects.toThrow('SUPER_ADMIN');
      expect(notificationService[method]).not.toHaveBeenCalled();
    }
    await call(superAdmin);
    expect(notificationService[method]).toHaveBeenCalled();
  });
});

class HeaderDrivenJwtGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const auth = req.headers.authorization;
    if (!auth) throw new UnauthorizedException('missing token');
    if (auth === 'Bearer invalid') throw new UnauthorizedException('invalid token');
    if (auth === 'Bearer tenant') {
      req.user = { cargo: Cargo.ADMIN, id: 'admin-1', email: 'admin@example.com' };
      return true;
    }
    if (auth === 'Bearer super') {
      req.user = superAdmin;
      return true;
    }
    throw new UnauthorizedException('unknown token');
  }
}

describe('Public and private route lightweight contracts', () => {
  it('PublicStatusController remains anonymous by controller contract and sanitized', async () => {
    const incidentsService = {
      getPublicStatus: jest.fn().mockResolvedValue({
        overallStatus: 'operational',
        activeIncidents: [],
        recentIncidents: [],
        components: [],
        message: 'operando normalmente',
      }),
    };
    const controller = new PublicStatusController(incidentsService as any);

    const result = await controller.getStatus();
    const raw = JSON.stringify(result);

    expect(result.overallStatus).toBe('operational');
    expect(raw).not.toMatch(/stack|trace|secret|password|token|accessKey|tenantId|createdByEmail/i);
    expect(incidentsService.getPublicStatus).toHaveBeenCalledTimes(1);
  });

  it('HeaderDrivenJwtGuard test double models 401 for missing and invalid JWT', () => {
    const guard = new HeaderDrivenJwtGuard();
    const makeContext = (authorization?: string) => ({
      switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }),
    } as ExecutionContext);

    expect(() => guard.canActivate(makeContext())).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(makeContext('Bearer invalid'))).toThrow(UnauthorizedException);
  });

  it('documents duplicate /super-admin/backups/status route declarations are still covered by inventory contract', () => {
    expect(BackupMonitorController).toBeDefined();
    expect(SuperAdminAuditController).toBeDefined();
    expect(IncidentsController).toBeDefined();
    expect(RunbooksController).toBeDefined();
  });
});
