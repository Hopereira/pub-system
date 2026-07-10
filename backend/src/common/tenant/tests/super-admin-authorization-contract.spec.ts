import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import * as fs from 'fs';
import * as path from 'path';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../guards/super-admin.guard';
import { SuperAdminController } from '../controllers/super-admin.controller';
import { SuperAdminHardDeleteAuthorizationController } from '../controllers/super-admin-hard-delete-authorization.controller';
import {
  SuperAdminAuditController,
} from '../../../modulos/audit/super-admin-audit.controller';
import {
  SuperAdminTenantAuditController,
} from '../../../modulos/audit/super-admin-tenant-audit.controller';
import {
  SuperAdminSupportController,
  SuperAdminNotificationsController,
} from '../../../modulos/support/support.controller';
import {
  SuperAdminClientErrorsController,
  SuperAdminTenantClientErrorsController,
} from '../../../modulos/client-errors/client-errors.controller';
import { IncidentsController } from '../../../modulos/incidents/incidents.controller';
import { BackupMonitorController } from '../../../modulos/backup-monitor/backup-monitor.controller';
import { OperationsController } from '../../../modulos/operations/operations.controller';
import { RunbooksController } from '../../../modulos/runbooks/runbooks.controller';
import { SentryTestController } from '../../../modulos/sentry-test/sentry-test.controller';
import { CommercialLeadController } from '../../../modulos/commercial-lead/commercial-lead.controller';
import { TenantTimelineController } from '../../../modulos/tenant-timeline/tenant-timeline.controller';

const forbiddenRoles = ['ADMIN', 'GERENTE', 'CAIXA', 'GARCOM'];
const superAdmin = { cargo: 'SUPER_ADMIN', id: 'sa-1', sub: 'sa-1', email: 'sa@example.com' };
const validUuid = '11111111-1111-4111-8111-111111111111';
const req = {
  ip: '127.0.0.1',
  headers: { 'user-agent': 'jest', 'x-request-id': 'req-1' },
  socket: { remoteAddress: '127.0.0.1' },
} as any;

type MockBag = Record<string, jest.Mock>;
type ControllerClass = new (...args: any[]) => unknown;

function mockBag(defaultValue: any = { ok: true }): MockBag {
  return new Proxy(
    {},
    {
      get(target: MockBag, prop: string | symbol) {
        if (typeof prop !== 'string') return undefined;
        if (!target[prop]) target[prop] = jest.fn().mockResolvedValue(defaultValue);
        return target[prop];
      },
    },
  ) as MockBag;
}

function clearBags(...bags: MockBag[]) {
  for (const bag of bags) {
    for (const value of Object.values(bag)) value.mockClear();
  }
}

function expectNoServiceCalls(...bags: MockBag[]) {
  for (const bag of bags) {
    for (const fn of Object.values(bag)) {
      expect(fn).not.toHaveBeenCalled();
    }
  }
}

async function expectForbiddenForTenantRoles(
  call: (user: any) => unknown | Promise<unknown>,
  ...bags: MockBag[]
) {
  for (const cargo of forbiddenRoles) {
    clearBags(...bags);
    await expect(Promise.resolve().then(() => call({ cargo, id: `${cargo.toLowerCase()}-1` })))
      .rejects.toBeInstanceOf(ForbiddenException);
    expectNoServiceCalls(...bags);
  }
}

function expectClassUsesJwtGuard(controller: ControllerClass) {
  const guards = Reflect.getMetadata(GUARDS_METADATA, controller) ?? [];
  expect(guards).toContain(JwtAuthGuard);
}

function expectClassUsesSuperAdminGuard(controller: ControllerClass) {
  const guards = Reflect.getMetadata(GUARDS_METADATA, controller) ?? [];
  expect(guards).toContain(SuperAdminGuard);
}

describe('Super Admin authorization contract', () => {
  describe('JWT guard metadata', () => {
    it.each([
      SuperAdminController,
      SuperAdminHardDeleteAuthorizationController,
      SuperAdminAuditController,
      SuperAdminTenantAuditController,
      SuperAdminSupportController,
      SuperAdminNotificationsController,
      SuperAdminClientErrorsController,
      SuperAdminTenantClientErrorsController,
      IncidentsController,
      BackupMonitorController,
      OperationsController,
      RunbooksController,
      SentryTestController,
      CommercialLeadController,
      TenantTimelineController,
    ])('%p keeps JwtAuthGuard at controller level', (controller) => {
      expectClassUsesJwtGuard(controller);
    });
  });

  describe('SuperAdminGuard pilot metadata', () => {
    it.each([
      SuperAdminController,
      SuperAdminHardDeleteAuthorizationController,
      RunbooksController,
      SuperAdminAuditController,
      SuperAdminTenantAuditController,
      OperationsController,
      SuperAdminSupportController,
      IncidentsController,
      SuperAdminClientErrorsController,
      SuperAdminNotificationsController,
      SuperAdminTenantClientErrorsController,
      CommercialLeadController,
      TenantTimelineController,
      SentryTestController,
      BackupMonitorController,
    ])('%p keeps SuperAdminGuard at controller level', (controller) => {
      expectClassUsesSuperAdminGuard(controller);
    });
  });

  describe('SuperAdminController critical tenant lifecycle routes', () => {
    let superAdminService: MockBag;
    let provisioningService: MockBag;
    let passwordResetService: MockBag;
    let emailService: MockBag;
    let auditService: MockBag;
    let tenantDeletionService: MockBag;
    let controller: SuperAdminController;

    beforeEach(() => {
      superAdminService = mockBag();
      provisioningService = mockBag();
      passwordResetService = mockBag({ url: 'https://reset.test', emailSent: false });
      emailService = mockBag({ status: 'sent' });
      auditService = mockBag();
      tenantDeletionService = mockBag();
      superAdminService.getTenantDetails.mockResolvedValue({
        id: 'tenant-1',
        nome: 'Tenant',
        slug: 'tenant',
        admin: { id: 'admin-1', nome: 'Admin', email: 'admin@example.com' },
      });
      controller = new SuperAdminController(
        superAdminService as any,
        provisioningService as any,
        passwordResetService as any,
        emailService as any,
        auditService as any,
        tenantDeletionService as any,
      );
    });

    const bags = () => [
      superAdminService,
      provisioningService,
      passwordResetService,
      emailService,
      auditService,
      tenantDeletionService,
    ];

    it.each([
      ['DELETE /super-admin/tenants/:id', (c: SuperAdminController, u: any) => c.deleteTenant(u, 'tenant-1', 'motivo valido', req), 'deleteTenant'],
      ['DELETE /super-admin/tenants/:id/hard', (c: SuperAdminController, u: any) => c.hardDeleteTenant(u, 'tenant-1', 'motivo valido', 'tenant', 'EXCLUIR DEFINITIVAMENTE', req), 'executeHardDelete'],
      ['POST /super-admin/tenants/:id/schedule-deletion', (c: SuperAdminController, u: any) => c.scheduleTenantDeletion(u, 'tenant-1', 'motivo valido', 15, req), 'scheduleTenantDeletion'],
      ['POST /super-admin/tenants/:id/suspend', (c: SuperAdminController, u: any) => c.suspendTenant(u, 'tenant-1', 'motivo valido', req), 'suspendTenant'],
      ['POST /super-admin/tenants/:id/reactivate', (c: SuperAdminController, u: any) => c.reactivateTenant(u, 'tenant-1', 'motivo valido', req), 'reactivateTenant'],
      ['POST /super-admin/tenants/:id/suspend-by-trial', (c: SuperAdminController, u: any) => c.suspendByTrial(u, 'tenant-1', 'motivo valido', req), 'suspendByTrial'],
      ['PATCH /super-admin/tenants/:id/plan', (c: SuperAdminController, u: any) => c.changePlan(u, 'tenant-1', 'PRO', 'motivo valido', req), 'changeTenantPlan'],
      ['POST /super-admin/tenants/:id/reset-admin-password', (c: SuperAdminController, u: any) => c.resetAdminPassword(u, 'tenant-1', 'NovaSenha123', 'motivo valido', req), 'resetAdminPassword'],
      ['POST /super-admin/tenants/:id/generate-password-link', (c: SuperAdminController, u: any) => c.generatePasswordLink(u, 'tenant-1', undefined, 'motivo valido', req), 'sendResetEmail'],
      ['POST /super-admin/tenants/:id/extend-trial', (c: SuperAdminController, u: any) => c.extendTrial(u, 'tenant-1', 7, 'motivo valido', req), 'extendTrial'],
      ['POST /super-admin/tenants/:id/end-trial', (c: SuperAdminController, u: any) => c.endTrial(u, 'tenant-1', 'motivo valido', req), 'endTrial'],
    ])('%s blocks tenant roles before service calls and allows SUPER_ADMIN', async (_route, call, expectedServiceMethod) => {
      await expectForbiddenForTenantRoles((user) => call(controller, user), ...bags());
      clearBags(...bags());
      await expect(Promise.resolve(call(controller, superAdmin))).resolves.toBeDefined();
      const allMocks = Object.assign(
        {},
        superAdminService,
        provisioningService,
        passwordResetService,
        emailService,
        auditService,
        tenantDeletionService,
      );
      expect(allMocks[expectedServiceMethod]).toHaveBeenCalled();
    });
  });

  describe('SuperAdminHardDeleteAuthorizationController routes', () => {
    let authorizationService: MockBag;
    let controller: SuperAdminHardDeleteAuthorizationController;

    beforeEach(() => {
      authorizationService = mockBag({
        canRequestAuthorization: true,
        canExecuteHardDelete: false,
        reasons: [],
      });
      controller = new SuperAdminHardDeleteAuthorizationController(authorizationService as any);
    });

    it.each([
      [
        'GET /super-admin/tenants/:id/hard-delete/eligibility',
        (c: SuperAdminHardDeleteAuthorizationController, u: any) => c.getHardDeleteEligibility(u, validUuid, req),
        'getEligibility',
      ],
      [
        'POST /super-admin/tenants/:id/hard-delete/authorize',
        (c: SuperAdminHardDeleteAuthorizationController, u: any) => c.authorizeHardDelete(
          u,
          validUuid,
          {
            reason: 'Contrato encerrado e prazo vencido.',
            confirmationToken: 'tenant',
            confirmText: 'AUTORIZAR HARD DELETE',
            expiresInMinutes: 15,
          },
          req,
        ),
        'authorizeHardDelete',
      ],
      [
        'POST /super-admin/tenants/:id/hard-delete/revoke',
        (c: SuperAdminHardDeleteAuthorizationController, u: any) => c.revokeHardDeleteAuthorization(
          u,
          validUuid,
          { reason: 'Cancelamento operacional' },
          req,
        ),
        'revokeAuthorization',
      ],
    ])('%s blocks tenant roles before service calls and allows SUPER_ADMIN', async (_route, call, expectedServiceMethod) => {
      await expectForbiddenForTenantRoles((user) => call(controller, user), authorizationService);
      clearBags(authorizationService);
      await expect(Promise.resolve(call(controller, superAdmin))).resolves.toBeDefined();
      expect(authorizationService[expectedServiceMethod]).toHaveBeenCalled();
    });
  });

  describe('Audit controllers', () => {
    it('blocks tenant roles from global audit logs and allows SUPER_ADMIN', async () => {
      const auditService = mockBag({ items: [], total: 0 });
      const controller = new SuperAdminAuditController(auditService as any);
      await expectForbiddenForTenantRoles((user) => controller.listAll(user, {}), auditService);
      await controller.listAll(superAdmin, {});
      expect(auditService.findAllForSuperAdmin).toHaveBeenCalled();
    });

    it('blocks tenant roles from tenant audit logs and allows SUPER_ADMIN', async () => {
      const auditService = mockBag({ items: [], total: 0 });
      const controller = new SuperAdminTenantAuditController(auditService as any);
      await expectForbiddenForTenantRoles((user) => controller.listByTenant(user, 'tenant-1', {}), auditService);
      await controller.listByTenant(superAdmin, 'tenant-1', {});
      expect(auditService.findByTenantForSuperAdmin).toHaveBeenCalledWith('tenant-1', expect.any(Object));
    });
  });

  describe('SuperAdminSupportController critical support routes', () => {
    let supportService: MockBag;
    let clientErrorsService: MockBag;
    let attachmentService: MockBag;
    let controller: SuperAdminSupportController;

    beforeEach(() => {
      supportService = mockBag({ id: validUuid, tenantId: 'tenant-1', frontendTraceId: null });
      clientErrorsService = mockBag([]);
      attachmentService = mockBag();
      controller = new SuperAdminSupportController(
        supportService as any,
        clientErrorsService as any,
        attachmentService as any,
      );
    });

    it.each([
      ['GET tickets', (u: any) => controller.listTickets(u, {} as any), 'supportService', 'listAllTickets'],
      ['GET ticket detail', (u: any) => controller.getTicket(u, validUuid), 'supportService', 'getTicketForSuperAdmin'],
      ['PATCH ticket', (u: any) => controller.updateTicket(u, validUuid, {} as any), 'supportService', 'updateTicketBySuperAdmin'],
      ['POST comment', (u: any) => controller.addComment(u, validUuid, { message: 'ok' } as any), 'supportService', 'addCommentBySuperAdmin'],
      ['POST assign', (u: any) => controller.assignTicket(u, validUuid, 'sa-2'), 'supportService', 'assignTicket'],
      ['POST resolve', (u: any) => controller.resolveTicket(u, validUuid, 'done'), 'supportService', 'resolveTicket'],
      ['POST close', (u: any) => controller.closeTicket(u, validUuid, 'done'), 'supportService', 'closeTicket'],
      ['POST attachment', (u: any) => controller.uploadAttachment(u, validUuid, { originalname: 'a.txt' } as any, undefined, req), 'attachmentService', 'upload'],
      ['GET attachments', (u: any) => controller.listAttachments(u, validUuid), 'attachmentService', 'listByTicket'],
      ['GET attachment download', (u: any) => controller.downloadAttachment(u, validUuid, validUuid), 'attachmentService', 'getDownloadUrl'],
      ['DELETE attachment', (u: any) => controller.deleteAttachmentBySuperAdmin(u, validUuid, validUuid, req), 'attachmentService', 'softDelete'],
      ['GET related client errors', (u: any) => controller.getRelatedErrors(u, validUuid), 'supportService', 'getTicketForSuperAdmin'],
    ])('%s blocks tenant roles before service calls and allows SUPER_ADMIN', async (_name, call, expectedBagName, expectedMethod) => {
      await expectForbiddenForTenantRoles(call, supportService, clientErrorsService, attachmentService);
      clearBags(supportService, clientErrorsService, attachmentService);
      await Promise.resolve(call(superAdmin));
      const expectedBag = expectedBagName === 'attachmentService' ? attachmentService : supportService;
      expect(expectedBag[expectedMethod]).toHaveBeenCalled();
    });
  });

  describe('Client error Super Admin controllers', () => {
    it.each([
      ['listAll', (c: SuperAdminClientErrorsController, u: any) => c.listAll(u, {} as any), 'listAll'],
      ['getOne', (c: SuperAdminClientErrorsController, u: any) => c.getOne(u, validUuid), 'getOne'],
      ['linkTicket', (c: SuperAdminClientErrorsController, u: any) => c.linkTicket(u, validUuid, validUuid), 'linkToTicket'],
    ])('%s blocks tenant roles and allows SUPER_ADMIN', async (_name, call, expected) => {
      const service = mockBag();
      const controller = new SuperAdminClientErrorsController(service as any);
      await expectForbiddenForTenantRoles((user) => call(controller, user), service);
      await call(controller, superAdmin);
      expect(service[expected]).toHaveBeenCalled();
    });

    it('linkTicket keeps the current service payload for SUPER_ADMIN', async () => {
      const service = mockBag();
      const controller = new SuperAdminClientErrorsController(service as any);
      await controller.linkTicket(superAdmin, validUuid, 'ticket-1');
      expect(service.linkToTicket).toHaveBeenCalledWith(validUuid, 'ticket-1', null);
    });

    it('listByTenant blocks tenant roles and allows SUPER_ADMIN', async () => {
      const service = mockBag();
      const controller = new SuperAdminTenantClientErrorsController(service as any);
      await expectForbiddenForTenantRoles((user) => controller.listByTenant(user, validUuid, {} as any), service);
      await controller.listByTenant(superAdmin, validUuid, {} as any);
      expect(service.listByTenant).toHaveBeenCalled();
    });

    it('listByTenant keeps tenant id and query payload for SUPER_ADMIN', async () => {
      const service = mockBag();
      const controller = new SuperAdminTenantClientErrorsController(service as any);
      const query = { severity: 'critical', page: 2 } as any;
      await controller.listByTenant(superAdmin, validUuid, query);
      expect(service.listByTenant).toHaveBeenCalledWith(validUuid, query);
    });
  });

  describe('SuperAdminNotificationsController', () => {
    it.each([
      ['list', (c: SuperAdminNotificationsController, u: any) => c.list(u), 'listAll'],
      ['countUnread', (c: SuperAdminNotificationsController, u: any) => c.countUnread(u), 'countUnread'],
      ['markRead', (c: SuperAdminNotificationsController, u: any) => c.markRead(u, validUuid), 'markRead'],
      ['markAllRead', (c: SuperAdminNotificationsController, u: any) => c.markAllRead(u), 'markAllRead'],
    ])('%s blocks tenant roles and allows SUPER_ADMIN', async (_name, call, expected) => {
      const service = mockBag({ count: 0 });
      const controller = new SuperAdminNotificationsController(service as any);
      await expectForbiddenForTenantRoles((user) => call(controller, user), service);
      await call(controller, superAdmin);
      expect(service[expected]).toHaveBeenCalled();
    });

    it('list keeps current default pagination arguments for SUPER_ADMIN', async () => {
      const service = mockBag();
      const controller = new SuperAdminNotificationsController(service as any);
      await controller.list(superAdmin);
      expect(service.listAll).toHaveBeenCalledWith(1, 50);
    });

    it('markRead keeps current id argument for SUPER_ADMIN', async () => {
      const service = mockBag();
      const controller = new SuperAdminNotificationsController(service as any);
      await controller.markRead(superAdmin, validUuid);
      expect(service.markRead).toHaveBeenCalledWith(validUuid);
    });
  });

  describe('CommercialLeadController', () => {
    let leadService: MockBag;
    let controller: CommercialLeadController;

    beforeEach(() => {
      leadService = mockBag({ id: validUuid });
      controller = new CommercialLeadController(leadService as any);
    });

    it.each([
      ['findAll', (u: any) => controller.findAll(u, {} as any), 'findAll'],
      ['getMetrics', (u: any) => controller.getMetrics(u), 'getMetrics'],
      ['findOne', (u: any) => controller.findOne(u, validUuid), 'findOne'],
      ['updateStatus', (u: any) => controller.updateStatus(u, validUuid, {} as any), 'updateStatus'],
    ])('%s blocks tenant roles and allows SUPER_ADMIN', async (_name, call, expected) => {
      await expectForbiddenForTenantRoles(call, leadService);
      await call(superAdmin);
      expect(leadService[expected]).toHaveBeenCalled();
    });

    it('findAll keeps current query payload for SUPER_ADMIN', async () => {
      const query = { status: 'new', page: 2 } as any;
      await controller.findAll(superAdmin, query);
      expect(leadService.findAll).toHaveBeenCalledWith(query);
    });

    it('updateStatus keeps current id and body payload for SUPER_ADMIN', async () => {
      const dto = { status: 'contacted', notes: 'Ligar amanhã' } as any;
      await controller.updateStatus(superAdmin, validUuid, dto);
      expect(leadService.updateStatus).toHaveBeenCalledWith(validUuid, dto);
    });
  });

  describe('TenantTimelineController', () => {
    let timelineService: MockBag;
    let auditService: MockBag;
    let controller: TenantTimelineController;

    beforeEach(() => {
      timelineService = mockBag({ id: 'event-1', tenantId: validUuid, type: 'manual_note' });
      auditService = mockBag();
      controller = new TenantTimelineController(timelineService as any, auditService as any);
    });

    it.each([
      ['list', (u: any) => controller.list(u, validUuid, {} as any), 'listByTenant'],
      [
        'addManualNote',
        (u: any) => controller.addManualNote(u, validUuid, { title: 'Nota manual', severity: 'info' } as any),
        'recordManualNote',
      ],
    ])('%s blocks tenant roles and allows SUPER_ADMIN', async (_name, call, expected) => {
      await expectForbiddenForTenantRoles(call, timelineService, auditService);
      await call(superAdmin);
      expect(timelineService[expected]).toHaveBeenCalled();
    });

    it('list keeps tenant id and query payload for SUPER_ADMIN', async () => {
      const query = { type: 'manual_note', page: 2 } as any;
      await controller.list(superAdmin, validUuid, query);
      expect(timelineService.listByTenant).toHaveBeenCalledWith(validUuid, query);
    });

    it('addManualNote keeps tenant id, body, actor payload and audit log for SUPER_ADMIN', async () => {
      const dto = { title: 'Nota manual', description: 'Contato registrado', severity: 'warning' } as any;
      const user = { ...superAdmin, nome: 'Super Admin' };

      await controller.addManualNote(user, validUuid, dto);

      expect(timelineService.recordManualNote).toHaveBeenCalledWith(validUuid, dto, {
        id: user.id,
        email: user.email,
        name: user.nome,
      });
      expect(auditService.log).toHaveBeenCalledWith({
        action: 'MANUAL_TIMELINE_NOTE',
        entityName: 'TenantTimeline',
        entityId: validUuid,
        tenantId: validUuid,
        funcionarioEmail: user.email,
        actorId: user.id,
        description: dto.title,
        severity: dto.severity,
        source: 'timeline',
      });
    });
  });

  describe('IncidentsController critical routes', () => {
    let incidentsService: MockBag;
    let backupMonitorService: MockBag;
    let controller: IncidentsController;

    beforeEach(() => {
      incidentsService = mockBag({ incident: {}, alreadyAcknowledged: false, created: true });
      backupMonitorService = mockBag({ status: 'ok', warnings: [], lastBackup: null });
      controller = new IncidentsController(incidentsService as any, backupMonitorService as any);
    });

    it.each([
      ['GET platform health', (u: any) => controller.getPlatformHealth(u), 'getPlatformHealth'],
      ['GET incidents', (u: any) => controller.list(u, {} as any), 'findAll'],
      ['GET incident', (u: any) => controller.getOne(u, validUuid), 'findById'],
      ['POST incident', (u: any) => controller.create(u, { title: 'x' } as any), 'create'],
      ['POST bulk ack', (u: any) => controller.bulkAcknowledge(u, { ids: [validUuid], reason: 'ok' } as any), 'bulkAcknowledge'],
      ['POST bulk resolve', (u: any) => controller.bulkResolve(u, { ids: [validUuid], reason: 'ok' } as any), 'bulkResolve'],
      ['POST bulk close', (u: any) => controller.bulkClose(u, { ids: [validUuid], reason: 'ok' } as any), 'bulkClose'],
      ['PATCH incident', (u: any) => controller.update(u, validUuid, {} as any), 'update'],
      ['POST event', (u: any) => controller.addEvent(u, validUuid, {} as any), 'addEvent'],
      ['POST resolve', (u: any) => controller.resolve(u, validUuid, { reason: 'ok' } as any), 'resolve'],
      ['POST close', (u: any) => controller.close(u, validUuid, { reason: 'ok' } as any), 'close'],
      ['PATCH publish', (u: any) => controller.publish(u, validUuid, {} as any), 'publishIncident'],
      ['POST affected tenant', (u: any) => controller.addAffectedTenant(u, validUuid, { tenantId: validUuid } as any), 'addAffectedTenant'],
      ['DELETE affected tenant', (u: any) => controller.removeAffectedTenant(u, validUuid, validUuid), 'removeAffectedTenant'],
      ['POST acknowledge', (u: any) => controller.acknowledge(u, validUuid), 'acknowledgeIncident'],
      ['POST from client error', (u: any) => controller.createFromClientError(u, validUuid), 'createFromClientError'],
    ])('%s blocks tenant roles before service calls and allows SUPER_ADMIN', async (_name, call, expected) => {
      await expectForbiddenForTenantRoles(call, incidentsService, backupMonitorService);
      clearBags(incidentsService, backupMonitorService);
      await expect(Promise.resolve(call(superAdmin))).resolves.toBeDefined();
      expect(incidentsService[expected]).toHaveBeenCalled();
    });
  });

  describe('BackupMonitorController critical routes', () => {
    let backupService: MockBag;
    let restoreTestService: MockBag;
    let auditService: MockBag;
    let controller: BackupMonitorController;

    beforeEach(() => {
      backupService = mockBag({ fileName: 'backup.sql' });
      restoreTestService = mockBag({ status: 'passed' });
      auditService = mockBag();
      backupService.getBackupRecord.mockResolvedValue({ fileName: 'backup.sql' });
      backupService.scanBackupDirectory.mockResolvedValue({ status: 'ok', reason: 'ok', scanned: 0, missing: 0 });
      backupService.executeCleanup.mockResolvedValue({ deleted: [], failed: [] });
      controller = new BackupMonitorController(
        backupService as any,
        restoreTestService as any,
        auditService as any,
      );
    });

    it.each([
      ['GET status', (u: any) => controller.getStatus(u), 'getCurrentStatus'],
      ['GET backups', (u: any) => controller.listRecords(u, {} as any), 'listBackupRecords'],
      ['GET backup record', (u: any) => controller.getRecord(u, 'backup-1'), 'getBackupRecordView'],
      ['POST create backup', (u: any) => controller.createBackup(u), 'createBackup'],
      ['POST scan', (u: any) => controller.scan(u, req), 'scanBackupDirectory'],
      ['POST cleanup preview', (u: any) => controller.previewCleanup(u, {} as any, req), 'previewCleanup'],
      ['POST cleanup execute', (u: any) => controller.executeCleanup(u, { confirmText: 'EXECUTAR LIMPEZA DE BACKUPS' } as any, req), 'executeCleanup'],
      ['DELETE backup', (u: any) => controller.deleteBackup(u, 'backup-1', { confirmText: 'EXCLUIR BACKUP' } as any, req), 'deleteBackup'],
      ['POST validate', (u: any) => controller.validateRecord(u, 'backup-1'), 'validateBackupFile'],
      ['POST restore test run', (u: any) => controller.runRestoreTest(u), 'runRestoreTest'],
    ])('%s blocks tenant roles before service calls and allows SUPER_ADMIN', async (_name, call, expected) => {
      await expectForbiddenForTenantRoles(call, backupService, restoreTestService, auditService);
      clearBags(backupService, restoreTestService, auditService);
      await expect(Promise.resolve(call(superAdmin))).resolves.toBeDefined();
      const bag = expected === 'runRestoreTest' ? restoreTestService : backupService;
      expect(bag[expected]).toHaveBeenCalled();
    });
  });

  describe('OperationsController', () => {
    it.each([
      ['deploy status', (c: OperationsController, u: any) => c.getDeployStatus(u), 'getDeployStatus'],
      ['infra status', (c: OperationsController, u: any) => c.getInfraStatus(u), 'getInfraStatus'],
      ['smoke status', (c: OperationsController, u: any) => c.getSmokeStatus(u), 'getSmokeStatus'],
      ['overview', (c: OperationsController, u: any) => c.getOverview(u), 'getOverview'],
    ])('%s blocks tenant roles and allows SUPER_ADMIN', async (_name, call, expected) => {
      const service = mockBag();
      const controller = new OperationsController(service as any);
      await expectForbiddenForTenantRoles((user) => call(controller, user), service);
      await call(controller, superAdmin);
      expect(service[expected]).toHaveBeenCalled();
    });
  });

  describe('RunbooksController', () => {
    it.each([
      ['findAll', (c: RunbooksController, u: any) => c.findAll(u), 'findAll'],
      ['recommend', (c: RunbooksController, u: any) => c.recommend(u, 'source', 'api', 'high'), 'recommend'],
      ['findBySlug', (c: RunbooksController, u: any) => c.findBySlug(u, 'p0-test'), 'findBySlug'],
    ])('%s blocks tenant roles and allows SUPER_ADMIN', async (_name, call, expected) => {
      const service = mockBag({ slug: 'p0-test' });
      const controller = new RunbooksController(service as any);
      await expectForbiddenForTenantRoles((user) => call(controller, user), service);
      call(controller, superAdmin);
      expect(service[expected]).toHaveBeenCalled();
    });
  });

  describe('SentryTestController', () => {
    const originalFlag = process.env.SENTRY_TEST_ENDPOINT_ENABLED;

    afterEach(() => {
      process.env.SENTRY_TEST_ENDPOINT_ENABLED = originalFlag;
    });

    it('blocks tenant roles before checking enabled flag or Sentry service', async () => {
      process.env.SENTRY_TEST_ENDPOINT_ENABLED = 'true';
      const sentryService = { isEnabled: true, captureJobException: jest.fn() };
      const controller = new SentryTestController(sentryService as any);
      await expectForbiddenForTenantRoles((user) => controller.triggerTestError(user));
      expect(sentryService.captureJobException).not.toHaveBeenCalled();
    });

    it('allows SUPER_ADMIN only when the endpoint flag is enabled', () => {
      process.env.SENTRY_TEST_ENDPOINT_ENABLED = 'true';
      const sentryService = { isEnabled: true, captureJobException: jest.fn() };
      const controller = new SentryTestController(sentryService as any);
      expect(controller.triggerTestError(superAdmin).ok).toBe(true);
      expect(sentryService.captureJobException).toHaveBeenCalled();
    });

    it('keeps the endpoint disabled behavior for SUPER_ADMIN when the flag is off', () => {
      process.env.SENTRY_TEST_ENDPOINT_ENABLED = 'false';
      const sentryService = { isEnabled: true, captureJobException: jest.fn() };
      const controller = new SentryTestController(sentryService as any);

      expect(() => controller.triggerTestError(superAdmin)).toThrow(ForbiddenException);
      expect(sentryService.captureJobException).not.toHaveBeenCalled();
    });
  });
});

describe('Super Admin backup status route inventory contract', () => {
  it('documents the current duplicate GET /super-admin/backups/status declarations', () => {
    const superAdminController = fs.readFileSync(
      path.join(__dirname, '..', 'controllers', 'super-admin.controller.ts'),
      'utf8',
    );
    const backupMonitorController = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', 'modulos', 'backup-monitor', 'backup-monitor.controller.ts'),
      'utf8',
    );

    expect(superAdminController).toMatch(/@Get\('backups\/status'\)/);
    expect(backupMonitorController).toMatch(/@Get\('super-admin\/backups\/status'\)/);
  });
});
