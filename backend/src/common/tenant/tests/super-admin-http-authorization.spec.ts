import { CanActivate, ExecutionContext, INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { Cargo } from '../../../modulos/funcionario/enums/cargo.enum';
import { SuperAdminController } from '../controllers/super-admin.controller';
import { SuperAdminHardDeleteAuthorizationController } from '../controllers/super-admin-hard-delete-authorization.controller';
import { SuperAdminService } from '../services/super-admin.service';
import { TenantProvisioningService } from '../services/tenant-provisioning.service';
import { TenantDeletionService } from '../services/tenant-deletion.service';
import { TenantHardDeleteAuthorizationService } from '../services/tenant-hard-delete-authorization.service';
import { PasswordResetService } from '../../../auth/password-reset.service';
import { EmailService } from '../../email/email.service';
import { AuditService } from '../../../modulos/audit/audit.service';
import { BackupMonitorController } from '../../../modulos/backup-monitor/backup-monitor.controller';
import { BackupMonitorService } from '../../../modulos/backup-monitor/backup-monitor.service';
import { BackupRestoreTestService } from '../../../modulos/backup-monitor/backup-restore-test.service';
import { SuperAdminAuditController } from '../../../modulos/audit/super-admin-audit.controller';
import { SuperAdminTenantAuditController } from '../../../modulos/audit/super-admin-tenant-audit.controller';
import { IncidentsController } from '../../../modulos/incidents/incidents.controller';
import { IncidentsService } from '../../../modulos/incidents/incidents.service';
import { PublicStatusController } from '../../../modulos/incidents/public-status.controller';
import { RunbooksController } from '../../../modulos/runbooks/runbooks.controller';
import { RunbooksService } from '../../../modulos/runbooks/runbooks.service';
import { OperationsController } from '../../../modulos/operations/operations.controller';
import { OperationsService } from '../../../modulos/operations/operations.service';
import {
  SuperAdminClientErrorsController,
  SuperAdminTenantClientErrorsController,
} from '../../../modulos/client-errors/client-errors.controller';
import { ClientErrorsService } from '../../../modulos/client-errors/client-errors.service';
import {
  SuperAdminNotificationsController,
  SuperAdminSupportController,
} from '../../../modulos/support/support.controller';
import { SupportService } from '../../../modulos/support/support.service';
import { SupportAttachmentService } from '../../../modulos/support/support-attachment.service';
import { SuperAdminNotificationService } from '../../../modulos/support/super-admin-notification.service';
import { SuperAdminAlertService } from '../../../modulos/support/super-admin-alert.service';
import { CommercialLeadController } from '../../../modulos/commercial-lead/commercial-lead.controller';
import { CommercialLeadService } from '../../../modulos/commercial-lead/commercial-lead.service';
import { TenantTimelineController } from '../../../modulos/tenant-timeline/tenant-timeline.controller';
import { TenantTimelineService } from '../../../modulos/tenant-timeline/tenant-timeline.service';
import { SentryTestController } from '../../../modulos/sentry-test/sentry-test.controller';
import { SentryService } from '../../monitoring/sentry.service';

class FakeJwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const auth = req.headers.authorization;

    if (!auth) throw new UnauthorizedException('missing token');
    if (auth === 'Bearer invalid') throw new UnauthorizedException('invalid token');

    const roleByToken: Record<string, Cargo> = {
      'Bearer fake-super-admin': Cargo.SUPER_ADMIN,
      'Bearer fake-admin': Cargo.ADMIN,
      'Bearer fake-gerente': Cargo.GERENTE,
      'Bearer fake-caixa': Cargo.CAIXA,
      'Bearer fake-garcom': Cargo.GARCOM,
    };

    const cargo = roleByToken[auth];
    if (!cargo) throw new UnauthorizedException('unknown token');

    req.user = {
      cargo,
      id: `${cargo.toLowerCase()}-1`,
      sub: `${cargo.toLowerCase()}-1`,
      email: `${cargo.toLowerCase()}@example.com`,
    };
    return true;
  }
}

describe('Super Admin HTTP authorization e2e minimal', () => {
  let app: INestApplication;

  const superAdminService = {
    getPlatformMetrics: jest.fn().mockResolvedValue({ totalTenants: 2, activeTenants: 1 }),
    listTenants: jest.fn().mockResolvedValue([{ id: 'tenant-1', slug: 'tenant-one' }]),
    getTenantDetails: jest.fn().mockResolvedValue({
      id: 'tenant-1',
      nome: 'Tenant One',
      slug: 'tenant-one',
      admin: { id: 'func-1', nome: 'Admin', email: 'admin@example.com' },
    }),
    suspendTenant: jest.fn().mockResolvedValue({ id: 'tenant-1', status: 'SUSPENSO' }),
    reactivateTenant: jest.fn().mockResolvedValue({ id: 'tenant-1', status: 'ATIVO' }),
    changeTenantPlan: jest.fn().mockResolvedValue({ id: 'tenant-1', plano: 'PRO' }),
    deleteTenant: jest.fn().mockResolvedValue({ id: 'tenant-1', status: 'INATIVO' }),
    scheduleTenantDeletion: jest.fn().mockResolvedValue({ id: 'tenant-1', scheduledDeletionAt: '2026-07-24T00:00:00.000Z' }),
    updateTenant: jest.fn().mockResolvedValue({ id: 'tenant-1', nome: 'Tenant Atualizado' }),
    resetAdminPassword: jest.fn().mockResolvedValue({ success: true }),
    listTenantFuncionarios: jest.fn().mockResolvedValue([{ id: 'func-1', nome: 'Admin' }]),
    getEmpresaByTenantId: jest.fn().mockResolvedValue({ id: 'empresa-1', nomeFantasia: 'Tenant One' }),
    updateEmpresaByTenantId: jest.fn().mockResolvedValue({ id: 'empresa-1', nomeFantasia: 'Tenant Atualizado' }),
    getTenantHealth: jest.fn().mockResolvedValue({ score: 98, alerts: [] }),
    getBackupStatus: jest.fn().mockResolvedValue({
      status: 'ok',
      source: 'super-admin-controller',
    }),
    getDashboardSummary: jest.fn().mockResolvedValue({ tenants: { total: 2 }, backup: { status: 'ok' } }),
    getTrialMetrics: jest.fn().mockResolvedValue({ activeTrials: 1, expiredTrials: 0 }),
    extendTrial: jest.fn().mockResolvedValue({ id: 'tenant-1', trialExtended: true }),
    endTrial: jest.fn().mockResolvedValue({ id: 'tenant-1', status: 'INATIVO' }),
    suspendByTrial: jest.fn().mockResolvedValue({ id: 'tenant-1', status: 'SUSPENSO' }),
    markAsDemo: jest.fn().mockResolvedValue({ id: 'tenant-1', tipo: 'DEMO_INTERNAL' }),
    unmarkAsDemo: jest.fn().mockResolvedValue({ id: 'tenant-1', tipo: 'NORMAL' }),
  };
  const provisioningService = {
    isSlugAvailable: jest.fn().mockResolvedValue(false),
    suggestSlugs: jest.fn().mockResolvedValue(['tenant-one-1', 'tenant-one-2']),
    provisionTenant: jest.fn(),
  };
  const passwordResetService = {
    sendResetEmail: jest.fn().mockResolvedValue({ url: 'https://reset.test/setup', emailSent: true }),
  };
  const emailService = { sendWelcomeEmail: jest.fn().mockResolvedValue({ status: 'sent' }) };
  const tenantDeletionService = {
    generateDeletionReport: jest.fn().mockResolvedValue({
      tenantId: '11111111-1111-4111-8111-111111111111',
      dryRun: true,
      tables: [],
    }),
    executeHardDelete: jest.fn(),
  };
  const hardDeleteAuthorizationService = {
    getEligibility: jest.fn().mockResolvedValue({
      canRequestAuthorization: true,
      canExecuteHardDelete: false,
      reasons: [],
      deletionReport: { tenantId: '11111111-1111-4111-8111-111111111111', dryRun: true },
      storageReport: { blockedUnsafeObjects: [] },
      backupStatus: { status: 'unknown' },
      activeAuthorization: null,
    }),
    authorizeHardDelete: jest.fn().mockResolvedValue({
      id: 'auth-1',
      tenantId: '11111111-1111-4111-8111-111111111111',
      expiresAt: '2026-07-10T12:15:00.000Z',
    }),
    revokeAuthorization: jest.fn().mockResolvedValue({
      id: 'auth-1',
      revokedAt: '2026-07-10T12:10:00.000Z',
    }),
  };
  const auditService = {
    log: jest.fn().mockResolvedValue(undefined),
    findAllForSuperAdmin: jest.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 50 }),
    findByTenantForSuperAdmin: jest.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 50 }),
    getAuditLogById: jest.fn(),
  };
  const backupMonitorService = {
    getCurrentStatus: jest.fn().mockResolvedValue({
      status: 'ok',
      source: 'backup-monitor-controller',
      warnings: [],
      lastBackup: null,
    }),
    listBackupRecords: jest.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 20 }),
    getBackupRecordView: jest.fn().mockResolvedValue({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      fileName: 'backup.sql',
    }),
    getBackupRecord: jest.fn().mockResolvedValue({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      fileName: 'backup.sql',
    }),
    validateBackupFile: jest.fn().mockResolvedValue({
      fileName: 'backup.sql',
      integrityStatus: 'valid',
    }),
    scanBackupDirectory: jest.fn().mockResolvedValue({
      status: 'ok',
      reason: 'ok',
      scanned: 1,
      missing: 0,
    }),
    previewCleanup: jest.fn().mockResolvedValue({
      candidatos: [],
      quantidade: 0,
      espacoLiberavelBytes: 0,
    }),
    executeCleanup: jest.fn(),
  };
  const restoreTestService = {
    getLastResult: jest.fn().mockResolvedValue({ status: 'passed', triggeredBy: 'manual' }),
    runRestoreTest: jest.fn().mockResolvedValue({ status: 'passed', durationMs: 1000 }),
  };
  const incidentsService = {
    findAll: jest.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 20 }),
    getPlatformHealth: jest.fn().mockResolvedValue({
      overallStatus: 'ok',
      checkedAt: '2026-05-30T12:00:00Z',
      services: [],
      openIncidents: 0,
      criticalClientErrorsLastHour: 0,
      criticalTicketsOpen: 0,
    }),
    resolve: jest.fn().mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      status: 'resolved',
    }),
    publishIncident: jest.fn().mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      isPublic: true,
      publicTitle: 'Instabilidade na API',
      publicMessage: 'Estamos investigando.',
    }),
    bulkResolve: jest.fn().mockResolvedValue({
      success: true,
      action: 'resolve',
      requested: 2,
      affected: 2,
      skipped: 0,
      ids: [
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
      ],
      message: '2 incidente(s) resolvido(s) com sucesso.',
    }),
    createFromClientError: jest.fn().mockResolvedValue({
      incident: { id: '33333333-3333-4333-8333-333333333333' },
      created: true,
    }),
    autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined),
    getPublicStatus: jest.fn().mockResolvedValue({
      overallStatus: 'operational',
      activeIncidents: [],
      recentIncidents: [],
      components: [],
      message: 'operando normalmente',
    }),
  };
  const runbooksService = {
    findAll: jest.fn().mockReturnValue([{ slug: 'p0-test', title: 'P0 Test' }]),
    recommend: jest.fn(),
    findBySlug: jest.fn(),
  };
  const operationsService = {
    getDeployStatus: jest.fn().mockResolvedValue({ status: 'ok', checkedAt: '2026-05-30T12:00:00Z' }),
    getInfraStatus: jest.fn().mockResolvedValue({ status: 'ok', checkedAt: '2026-05-30T12:00:00Z' }),
    getSmokeStatus: jest.fn().mockResolvedValue({ status: 'ok', checks: [], checkedAt: '2026-05-30T12:00:00Z' }),
    getOverview: jest.fn().mockResolvedValue({ deploy: {}, infra: {}, smoke: {}, checkedAt: '2026-05-30T12:00:00Z' }),
  };
  const clientErrorsService = {
    listAll: jest.fn().mockResolvedValue({ data: [], total: 0, page: 1, limit: 20 }),
    getOne: jest.fn().mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111' }),
    listByTenant: jest.fn().mockResolvedValue({ data: [], total: 0, page: 1, limit: 20 }),
    linkToTicket: jest.fn().mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      supportTicketId: 'ticket-1',
    }),
  };
  const supportService = {
    listAllTickets: jest.fn().mockResolvedValue({ data: [], total: 0, page: 1, limit: 20 }),
    resolveTicket: jest.fn().mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111', status: 'resolved' }),
  };
  const supportAttachmentService = {
    getDownloadUrl: jest.fn().mockResolvedValue({
      signedUrl: 'https://signed-url.example.com/file',
      originalFileName: 'screenshot.png',
      mimeType: 'image/png',
    }),
  };
  const notificationService = {
    listAll: jest.fn().mockResolvedValue({ data: [], total: 0, unread: 0 }),
    countUnread: jest.fn().mockResolvedValue(0),
    markRead: jest.fn().mockResolvedValue(undefined),
    markAllRead: jest.fn().mockResolvedValue(undefined),
  };
  const alertService = {
    alert: jest.fn().mockResolvedValue(undefined),
  };
  const commercialLeadService = {
    findAll: jest.fn().mockResolvedValue({ data: [], total: 0, page: 1, limit: 20 }),
    getMetrics: jest.fn().mockResolvedValue({ total: 0, byStatus: {}, byPlanInterest: {} }),
    findOne: jest.fn().mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111' }),
    updateStatus: jest.fn().mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      status: 'CONTACTED',
      notes: 'Ligar amanhã',
    }),
  };
  const tenantTimelineService = {
    listByTenant: jest.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 50 }),
    recordManualNote: jest.fn().mockResolvedValue({
      id: 'event-1',
      tenantId: '11111111-1111-4111-8111-111111111111',
      type: 'manual_note',
      title: 'Nota manual',
    }),
  };
  const sentryService = {
    isEnabled: true,
    captureJobException: jest.fn(),
  };
  const originalSentryTestFlag = process.env.SENTRY_TEST_ENDPOINT_ENABLED;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [
        SuperAdminController,
        SuperAdminHardDeleteAuthorizationController,
        BackupMonitorController,
        SuperAdminAuditController,
        SuperAdminTenantAuditController,
        IncidentsController,
        PublicStatusController,
        RunbooksController,
        OperationsController,
        SuperAdminClientErrorsController,
        SuperAdminTenantClientErrorsController,
        SuperAdminSupportController,
        SuperAdminNotificationsController,
        CommercialLeadController,
        TenantTimelineController,
        SentryTestController,
      ],
      providers: [
        { provide: SuperAdminService, useValue: superAdminService },
        { provide: TenantProvisioningService, useValue: provisioningService },
        { provide: PasswordResetService, useValue: passwordResetService },
        { provide: EmailService, useValue: emailService },
        { provide: AuditService, useValue: auditService },
        { provide: TenantDeletionService, useValue: tenantDeletionService },
        { provide: TenantHardDeleteAuthorizationService, useValue: hardDeleteAuthorizationService },
        { provide: BackupMonitorService, useValue: backupMonitorService },
        { provide: BackupRestoreTestService, useValue: restoreTestService },
        { provide: IncidentsService, useValue: incidentsService },
        { provide: RunbooksService, useValue: runbooksService },
        { provide: OperationsService, useValue: operationsService },
        { provide: ClientErrorsService, useValue: clientErrorsService },
        { provide: SupportService, useValue: supportService },
        { provide: SupportAttachmentService, useValue: supportAttachmentService },
        { provide: SuperAdminNotificationService, useValue: notificationService },
        { provide: SuperAdminAlertService, useValue: alertService },
        { provide: CommercialLeadService, useValue: commercialLeadService },
        { provide: TenantTimelineService, useValue: tenantTimelineService },
        { provide: SentryService, useValue: sentryService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useClass(FakeJwtAuthGuard)
      .compile();

    app = module.createNestApplication();
    await app.init();
  }, 30000);

  afterAll(async () => {
    if (app) await app.close();
    process.env.SENTRY_TEST_ENDPOINT_ENABLED = originalSentryTestFlag;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.SENTRY_TEST_ENDPOINT_ENABLED = originalSentryTestFlag;
  });

  describe('private Super Admin routes', () => {
    const tenantProvisioningBody = {
      nome: 'Tenant Teste Provisionamento',
      slug: 'tenant-teste-provisionamento',
      plano: 'FREE',
      nomeFantasia: 'Tenant Teste',
      adminNome: 'Admin Teste',
      adminEmail: 'admin.provisionamento@example.com',
      adminSenha: 'SenhaTeste123',
    };

    const privateRoutes: Array<[string, string, jest.Mock]> = [
      ['/super-admin/runbooks', 'get', runbooksService.findAll],
      ['/super-admin/audit-logs', 'get', auditService.findAllForSuperAdmin],
      ['/super-admin/tenants/tenant-1/audit-logs', 'get', auditService.findByTenantForSuperAdmin],
      ['/super-admin/metrics', 'get', superAdminService.getPlatformMetrics],
      ['/super-admin/tenants', 'get', superAdminService.listTenants],
      ['/super-admin/tenants/11111111-1111-4111-8111-111111111111', 'get', superAdminService.getTenantDetails],
      ['/super-admin/slugs/tenant-one/available', 'get', provisioningService.isSlugAvailable],
      ['/super-admin/tenants/11111111-1111-4111-8111-111111111111/funcionarios', 'get', superAdminService.listTenantFuncionarios],
      ['/super-admin/tenants/11111111-1111-4111-8111-111111111111/empresa', 'get', superAdminService.getEmpresaByTenantId],
      ['/super-admin/tenants/11111111-1111-4111-8111-111111111111/health', 'get', superAdminService.getTenantHealth],
      ['/super-admin/backups/status', 'get', superAdminService.getBackupStatus],
      ['/super-admin/dashboard/summary', 'get', superAdminService.getDashboardSummary],
      ['/super-admin/trial-metrics', 'get', superAdminService.getTrialMetrics],
      ['/super-admin/tenants/11111111-1111-4111-8111-111111111111/deletion-report', 'get', tenantDeletionService.generateDeletionReport],
      ['/super-admin/incidents', 'get', incidentsService.findAll],
      ['/super-admin/operations/deploy-status', 'get', operationsService.getDeployStatus],
      ['/super-admin/operations/infra-status', 'get', operationsService.getInfraStatus],
      ['/super-admin/operations/smoke-status', 'get', operationsService.getSmokeStatus],
      ['/super-admin/operations/overview', 'get', operationsService.getOverview],
      ['/super-admin/client-errors', 'get', clientErrorsService.listAll],
      ['/super-admin/client-errors/11111111-1111-4111-8111-111111111111', 'get', clientErrorsService.getOne],
      ['/super-admin/client-errors/11111111-1111-4111-8111-111111111111/link-ticket', 'post', clientErrorsService.linkToTicket],
      ['/super-admin/tenants/11111111-1111-4111-8111-111111111111/client-errors', 'get', clientErrorsService.listByTenant],
      ['/super-admin/notifications', 'get', notificationService.listAll],
      ['/super-admin/notifications/unread-count', 'get', notificationService.countUnread],
      ['/super-admin/notifications/11111111-1111-4111-8111-111111111111/read', 'post', notificationService.markRead],
      ['/super-admin/notifications/read-all', 'post', notificationService.markAllRead],
      ['/super-admin/leads', 'get', commercialLeadService.findAll],
      ['/super-admin/leads/metrics', 'get', commercialLeadService.getMetrics],
      ['/super-admin/leads/11111111-1111-4111-8111-111111111111', 'get', commercialLeadService.findOne],
      ['/super-admin/leads/11111111-1111-4111-8111-111111111111/status', 'patch', commercialLeadService.updateStatus],
      ['/super-admin/tenants/11111111-1111-4111-8111-111111111111/timeline', 'get', tenantTimelineService.listByTenant],
    ];

    it.each(privateRoutes)('%s returns 401 without JWT', async (path, method) => {
      await (request(app.getHttpServer()) as any)[method](path).expect(401);
    });

    it.each(privateRoutes)('%s returns 401 with invalid JWT', async (path, method) => {
      await (request(app.getHttpServer()) as any)[method](path)
        .set('Authorization', 'Bearer invalid')
        .expect(401);
    });

    it.each(['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom'])(
      'GET /super-admin/runbooks returns 403 for %s',
      async (token) => {
        await request(app.getHttpServer())
          .get('/super-admin/runbooks')
          .set('Authorization', `Bearer ${token}`)
          .expect(403);
        expect(runbooksService.findAll).not.toHaveBeenCalled();
      },
    );

    it.each(['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom'])(
      'GET /super-admin/tenants/:tenantId/audit-logs returns 403 for %s',
      async (token) => {
        await request(app.getHttpServer())
          .get('/super-admin/tenants/tenant-1/audit-logs')
          .set('Authorization', `Bearer ${token}`)
          .expect(403);
        expect(auditService.findByTenantForSuperAdmin).not.toHaveBeenCalled();
      },
    );

    const mainReadOnlyRoutes: Array<{
      path: string;
      serviceMethods: jest.Mock[];
    }> = [
      { path: '/super-admin/metrics', serviceMethods: [superAdminService.getPlatformMetrics] },
      { path: '/super-admin/tenants', serviceMethods: [superAdminService.listTenants] },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111',
        serviceMethods: [superAdminService.getTenantDetails],
      },
      {
        path: '/super-admin/slugs/tenant-one/available',
        serviceMethods: [provisioningService.isSlugAvailable, provisioningService.suggestSlugs],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/funcionarios',
        serviceMethods: [superAdminService.listTenantFuncionarios],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/empresa',
        serviceMethods: [superAdminService.getEmpresaByTenantId],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/health',
        serviceMethods: [superAdminService.getTenantHealth],
      },
      { path: '/super-admin/dashboard/summary', serviceMethods: [superAdminService.getDashboardSummary] },
      { path: '/super-admin/trial-metrics', serviceMethods: [superAdminService.getTrialMetrics] },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/deletion-report',
        serviceMethods: [tenantDeletionService.generateDeletionReport],
      },
      { path: '/super-admin/backups/status', serviceMethods: [superAdminService.getBackupStatus] },
    ];

    it.each(mainReadOnlyRoutes)('$path returns 401 without JWT before service calls', async ({ path, serviceMethods }) => {
      await request(app.getHttpServer()).get(path).expect(401);

      for (const serviceMethod of serviceMethods) {
        expect(serviceMethod).not.toHaveBeenCalled();
      }
      expect(backupMonitorService.getCurrentStatus).not.toHaveBeenCalled();
    });

    it.each(mainReadOnlyRoutes)('$path returns 401 with invalid JWT before service calls', async ({ path, serviceMethods }) => {
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', 'Bearer invalid')
        .expect(401);

      for (const serviceMethod of serviceMethods) {
        expect(serviceMethod).not.toHaveBeenCalled();
      }
      expect(backupMonitorService.getCurrentStatus).not.toHaveBeenCalled();
    });

    it.each(mainReadOnlyRoutes)('$path returns 403 for tenant roles before service calls', async ({ path, serviceMethods }) => {
      for (const token of ['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom']) {
        jest.clearAllMocks();
        await request(app.getHttpServer())
          .get(path)
          .set('Authorization', `Bearer ${token}`)
          .expect(403);

        for (const serviceMethod of serviceMethods) {
          expect(serviceMethod).not.toHaveBeenCalled();
        }
        expect(backupMonitorService.getCurrentStatus).not.toHaveBeenCalled();
      }
    });

    it('GET /super-admin/metrics keeps response for SUPER_ADMIN', async () => {
      const response = { totalTenants: 7, activeTenants: 5 };
      superAdminService.getPlatformMetrics.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get('/super-admin/metrics')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.getPlatformMetrics).toHaveBeenCalledTimes(1);
    });

    it('GET /super-admin/tenants keeps response for SUPER_ADMIN', async () => {
      const response = [{ id: 'tenant-1', slug: 'tenant-one' }];
      superAdminService.listTenants.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get('/super-admin/tenants')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.listTenants).toHaveBeenCalledTimes(1);
    });

    it('GET /super-admin/tenants/:id keeps tenant id and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { id: tenantId, slug: 'tenant-one' };
      superAdminService.getTenantDetails.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get(`/super-admin/tenants/${tenantId}`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.getTenantDetails).toHaveBeenCalledWith(tenantId);
    });

    it('GET /super-admin/slugs/:slug/available keeps slug and response for SUPER_ADMIN', async () => {
      provisioningService.isSlugAvailable.mockResolvedValueOnce(false);
      provisioningService.suggestSlugs.mockResolvedValueOnce(['tenant-one-1']);

      const res = await request(app.getHttpServer())
        .get('/super-admin/slugs/tenant-one/available')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual({
        slug: 'tenant-one',
        available: false,
        suggestions: ['tenant-one-1'],
      });
      expect(provisioningService.isSlugAvailable).toHaveBeenCalledWith('tenant-one');
      expect(provisioningService.suggestSlugs).toHaveBeenCalledWith('tenant-one');
    });

    it('GET /super-admin/tenants/:id/funcionarios keeps tenant id and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = [{ id: 'func-1', nome: 'Admin' }];
      superAdminService.listTenantFuncionarios.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get(`/super-admin/tenants/${tenantId}/funcionarios`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.listTenantFuncionarios).toHaveBeenCalledWith(tenantId);
    });

    it('GET /super-admin/tenants/:id/empresa keeps tenant id and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { id: 'empresa-1', nomeFantasia: 'Tenant One' };
      superAdminService.getEmpresaByTenantId.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get(`/super-admin/tenants/${tenantId}/empresa`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.getEmpresaByTenantId).toHaveBeenCalledWith(tenantId);
    });

    it('GET /super-admin/tenants/:id/health keeps tenant id and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { score: 97, alerts: [] };
      superAdminService.getTenantHealth.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get(`/super-admin/tenants/${tenantId}/health`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.getTenantHealth).toHaveBeenCalledWith(tenantId);
    });

    it('GET /super-admin/dashboard/summary keeps response for SUPER_ADMIN', async () => {
      const response = { tenants: { total: 7 }, backup: { status: 'ok' } };
      superAdminService.getDashboardSummary.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get('/super-admin/dashboard/summary')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.getDashboardSummary).toHaveBeenCalledTimes(1);
    });

    it('GET /super-admin/trial-metrics keeps response for SUPER_ADMIN', async () => {
      const response = { activeTrials: 3, expiredTrials: 1 };
      superAdminService.getTrialMetrics.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get('/super-admin/trial-metrics')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.getTrialMetrics).toHaveBeenCalledTimes(1);
    });

    it('GET /super-admin/tenants/:id/deletion-report keeps tenant id and dry-run flag for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { tenantId, dryRun: true, tables: [] };
      tenantDeletionService.generateDeletionReport.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get(`/super-admin/tenants/${tenantId}/deletion-report`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(tenantDeletionService.generateDeletionReport).toHaveBeenCalledWith(tenantId, true);
    });

    it('GET /super-admin/tenants/:id/hard-delete/eligibility allows SUPER_ADMIN and does not call hard delete', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';

      const res = await request(app.getHttpServer())
        .get(`/super-admin/tenants/${tenantId}/hard-delete/eligibility`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body.canRequestAuthorization).toBe(true);
      expect(hardDeleteAuthorizationService.getEligibility).toHaveBeenCalledWith(
        tenantId,
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
      expect(tenantDeletionService.executeHardDelete).not.toHaveBeenCalled();
    });

    it('POST /super-admin/tenants/:id/hard-delete/authorize allows SUPER_ADMIN and does not call hard delete', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const body = {
        reason: 'Contrato encerrado e prazo de exclusão vencido.',
        confirmationToken: 'bar-teste',
        confirmText: 'AUTORIZAR HARD DELETE',
        expiresInMinutes: 15,
      };

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/hard-delete/authorize`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(201);

      expect(res.body.id).toBe('auth-1');
      expect(hardDeleteAuthorizationService.authorizeHardDelete).toHaveBeenCalledWith(
        tenantId,
        body,
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
      expect(tenantDeletionService.executeHardDelete).not.toHaveBeenCalled();
    });

    it('POST /super-admin/tenants/:id/hard-delete/revoke allows SUPER_ADMIN and does not call hard delete', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const body = { reason: 'Cancelamento da janela operacional' };

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/hard-delete/revoke`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(201);

      expect(res.body.id).toBe('auth-1');
      expect(hardDeleteAuthorizationService.revokeAuthorization).toHaveBeenCalledWith(
        tenantId,
        body,
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
      expect(tenantDeletionService.executeHardDelete).not.toHaveBeenCalled();
    });

    it.each([
      ['get', '/super-admin/tenants/11111111-1111-4111-8111-111111111111/hard-delete/eligibility', undefined, hardDeleteAuthorizationService.getEligibility],
      ['post', '/super-admin/tenants/11111111-1111-4111-8111-111111111111/hard-delete/authorize', {
        reason: 'Contrato encerrado e prazo de exclusão vencido.',
        confirmationToken: 'bar-teste',
        confirmText: 'AUTORIZAR HARD DELETE',
      }, hardDeleteAuthorizationService.authorizeHardDelete],
      ['post', '/super-admin/tenants/11111111-1111-4111-8111-111111111111/hard-delete/revoke', {
        reason: 'Cancelamento da janela operacional',
      }, hardDeleteAuthorizationService.revokeAuthorization],
    ])('%s %s blocks tenant roles before authorization service calls', async (method, path, body, serviceMethod) => {
      for (const token of ['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom']) {
        jest.clearAllMocks();
        let reqBuilder = (request(app.getHttpServer()) as any)[method](path).set('Authorization', `Bearer ${token}`);
        if (body) reqBuilder = reqBuilder.send(body);
        await reqBuilder.expect(403);
        expect(serviceMethod).not.toHaveBeenCalled();
        expect(tenantDeletionService.executeHardDelete).not.toHaveBeenCalled();
      }
    });

    it.each([
      ['get', '/super-admin/tenants/11111111-1111-4111-8111-111111111111/hard-delete/eligibility', undefined, hardDeleteAuthorizationService.getEligibility],
      ['post', '/super-admin/tenants/11111111-1111-4111-8111-111111111111/hard-delete/authorize', {
        reason: 'Contrato encerrado e prazo de exclusão vencido.',
        confirmationToken: 'bar-teste',
        confirmText: 'AUTORIZAR HARD DELETE',
      }, hardDeleteAuthorizationService.authorizeHardDelete],
      ['post', '/super-admin/tenants/11111111-1111-4111-8111-111111111111/hard-delete/revoke', {
        reason: 'Cancelamento da janela operacional',
      }, hardDeleteAuthorizationService.revokeAuthorization],
    ])('%s %s returns 401 without JWT before authorization service calls', async (method, path, body, serviceMethod) => {
      jest.clearAllMocks();
      let reqBuilder = (request(app.getHttpServer()) as any)[method](path);
      if (body) reqBuilder = reqBuilder.send(body);
      await reqBuilder.expect(401);
      expect(serviceMethod).not.toHaveBeenCalled();
      expect(tenantDeletionService.executeHardDelete).not.toHaveBeenCalled();
    });

    it('GET /super-admin/backups/status keeps duplicate route resolution on SuperAdminController', async () => {
      const response = { status: 'ok', source: 'super-admin-controller' };
      superAdminService.getBackupStatus.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get('/super-admin/backups/status')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.getBackupStatus).toHaveBeenCalledTimes(1);
      expect(backupMonitorService.getCurrentStatus).not.toHaveBeenCalled();
    });

    const tenantProvisioningSideEffectMocks = [
      provisioningService.provisionTenant,
      superAdminService.changeTenantPlan,
      tenantDeletionService.executeHardDelete,
      emailService.sendWelcomeEmail,
      passwordResetService.sendResetEmail,
    ];

    it('POST /super-admin/tenants returns 401 without JWT before provisioning calls', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/tenants')
        .send(tenantProvisioningBody)
        .expect(401);

      for (const serviceMethod of tenantProvisioningSideEffectMocks) {
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it('POST /super-admin/tenants returns 401 with invalid JWT before provisioning calls', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/tenants')
        .set('Authorization', 'Bearer invalid')
        .send(tenantProvisioningBody)
        .expect(401);

      for (const serviceMethod of tenantProvisioningSideEffectMocks) {
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it.each(['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom'])(
      'POST /super-admin/tenants returns 403 for %s before provisioning calls',
      async (token) => {
        await request(app.getHttpServer())
          .post('/super-admin/tenants')
          .set('Authorization', `Bearer ${token}`)
          .send(tenantProvisioningBody)
          .expect(403);

        for (const serviceMethod of tenantProvisioningSideEffectMocks) {
          expect(serviceMethod).not.toHaveBeenCalled();
        }
      },
    );

    it('POST /super-admin/tenants keeps body and response for SUPER_ADMIN without real provisioning side effects', async () => {
      const response = {
        tenant: { id: 'tenant-provisionado-1', slug: tenantProvisioningBody.slug },
        empresa: { id: 'empresa-provisionada-1', nomeFantasia: tenantProvisioningBody.nomeFantasia },
        ambientes: [],
        mesas: [],
        admin: { id: 'admin-provisionado-1', email: tenantProvisioningBody.adminEmail },
        credenciais: { email: tenantProvisioningBody.adminEmail, senhaTemporaria: 'SenhaTeste123' },
        emailStatus: 'mocked',
      };
      provisioningService.provisionTenant.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post('/super-admin/tenants')
        .set('Authorization', 'Bearer fake-super-admin')
        .send(tenantProvisioningBody)
        .expect(201);

      expect(res.body).toEqual(response);
      expect(provisioningService.provisionTenant).toHaveBeenCalledTimes(1);
      expect(provisioningService.provisionTenant.mock.calls[0]).toEqual([tenantProvisioningBody]);
      expect(superAdminService.changeTenantPlan).not.toHaveBeenCalled();
      expect(tenantDeletionService.executeHardDelete).not.toHaveBeenCalled();
      expect(emailService.sendWelcomeEmail).not.toHaveBeenCalled();
      expect(passwordResetService.sendResetEmail).not.toHaveBeenCalled();
    });

    const tenantDeletionRoutes: Array<{
      path: string;
      method: 'post' | 'delete';
      body: Record<string, unknown>;
      serviceMethod: jest.Mock;
    }> = [
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/schedule-deletion',
        method: 'post',
        body: { reason: 'Agendamento aprovado pelo cliente', daysUntilDeletion: 15 },
        serviceMethod: superAdminService.scheduleTenantDeletion,
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111',
        method: 'delete',
        body: { reason: 'Encerramento solicitado pelo cliente' },
        serviceMethod: superAdminService.deleteTenant,
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/hard',
        method: 'delete',
        body: {
          reason: 'Exclusao definitiva aprovada pelo cliente',
          confirmationToken: 'tenant-teste',
          confirmText: 'EXCLUIR DEFINITIVAMENTE',
        },
        serviceMethod: tenantDeletionService.executeHardDelete,
      },
    ];

    const tenantDeletionSideEffectMocks = [
      superAdminService.scheduleTenantDeletion,
      superAdminService.deleteTenant,
      tenantDeletionService.executeHardDelete,
      provisioningService.provisionTenant,
      superAdminService.changeTenantPlan,
      emailService.sendWelcomeEmail,
      passwordResetService.sendResetEmail,
    ];

    it.each(tenantDeletionRoutes)('$method $path returns 401 without JWT before deletion calls', async ({ path, method, body }) => {
      await (request(app.getHttpServer()) as any)[method](path)
        .send(body)
        .expect(401);

      for (const serviceMethod of tenantDeletionSideEffectMocks) {
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it.each(tenantDeletionRoutes)('$method $path returns 401 with invalid JWT before deletion calls', async ({ path, method, body }) => {
      await (request(app.getHttpServer()) as any)[method](path)
        .set('Authorization', 'Bearer invalid')
        .send(body)
        .expect(401);

      for (const serviceMethod of tenantDeletionSideEffectMocks) {
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it.each(tenantDeletionRoutes)('$method $path returns 403 for tenant roles before deletion calls', async ({ path, method, body }) => {
      for (const token of ['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom']) {
        jest.clearAllMocks();
        await (request(app.getHttpServer()) as any)[method](path)
          .set('Authorization', `Bearer ${token}`)
          .send(body)
          .expect(403);

        for (const serviceMethod of tenantDeletionSideEffectMocks) {
          expect(serviceMethod).not.toHaveBeenCalled();
        }
      }
    });

    it('POST /super-admin/tenants/:id/schedule-deletion keeps id, reason, days, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const body = { reason: 'Agendamento aprovado pelo cliente', daysUntilDeletion: 15 };
      const response = { id: tenantId, scheduledDeletionAt: '2026-07-24T00:00:00.000Z' };
      superAdminService.scheduleTenantDeletion.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/schedule-deletion`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(201);

      expect(res.body).toEqual(response);
      expect(superAdminService.scheduleTenantDeletion).toHaveBeenCalledWith(
        tenantId,
        body.reason,
        body.daysUntilDeletion,
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
      expect(tenantDeletionService.executeHardDelete).not.toHaveBeenCalled();
      expect(provisioningService.provisionTenant).not.toHaveBeenCalled();
    });

    it('DELETE /super-admin/tenants/:id keeps id, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const body = { reason: 'Encerramento solicitado pelo cliente' };
      const response = { id: tenantId, status: 'INATIVO' };
      superAdminService.deleteTenant.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .delete(`/super-admin/tenants/${tenantId}`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.deleteTenant).toHaveBeenCalledWith(
        tenantId,
        body.reason,
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
      expect(tenantDeletionService.executeHardDelete).not.toHaveBeenCalled();
      expect(provisioningService.provisionTenant).not.toHaveBeenCalled();
    });

    it('DELETE /super-admin/tenants/:id/hard keeps id, body, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const body = {
        reason: 'Exclusao definitiva aprovada pelo cliente',
        confirmationToken: 'tenant-teste',
        confirmText: 'EXCLUIR DEFINITIVAMENTE',
      };
      const response = { tenantId, deleted: true, tables: [] };
      tenantDeletionService.executeHardDelete.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .delete(`/super-admin/tenants/${tenantId}/hard`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(200);

      expect(res.body).toEqual(response);
      expect(tenantDeletionService.executeHardDelete).toHaveBeenCalledWith(
        tenantId,
        {
          confirmationToken: body.confirmationToken,
          confirmText: body.confirmText,
          reason: body.reason,
          actor: expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
        },
      );
      expect(superAdminService.deleteTenant).not.toHaveBeenCalled();
      expect(superAdminService.scheduleTenantDeletion).not.toHaveBeenCalled();
      expect(provisioningService.provisionTenant).not.toHaveBeenCalled();
    });

    const sensitiveActionRoutes: Array<{
      path: string;
      method: 'post' | 'put' | 'patch';
      body: Record<string, unknown>;
      serviceMethods: jest.Mock[];
    }> = [
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/suspend',
        method: 'post',
        body: { reason: 'Motivo valido para suspender' },
        serviceMethods: [superAdminService.suspendTenant],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/reactivate',
        method: 'post',
        body: { reason: 'Motivo valido para reativar' },
        serviceMethods: [superAdminService.reactivateTenant],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/plan',
        method: 'patch',
        body: { plano: 'PRO', reason: 'Alteracao de plano solicitada pelo cliente' },
        serviceMethods: [superAdminService.changeTenantPlan],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111',
        method: 'put',
        body: { nome: 'Tenant Atualizado', cnpj: '12345678000190', config: { tema: 'claro' }, reason: 'Ajuste cadastral' },
        serviceMethods: [superAdminService.updateTenant],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/empresa',
        method: 'patch',
        body: { nomeFantasia: 'Tenant Atualizado', telefone: '11999999999', reason: 'Ajuste da empresa' },
        serviceMethods: [superAdminService.updateEmpresaByTenantId],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/reset-admin-password',
        method: 'post',
        body: { novaSenha: 'NovaSenha123', reason: 'Solicitacao do cliente' },
        serviceMethods: [superAdminService.resetAdminPassword],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/resend-welcome-email',
        method: 'post',
        body: { reason: 'Reenvio solicitado' },
        serviceMethods: [superAdminService.getTenantDetails, emailService.sendWelcomeEmail, auditService.log],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/generate-password-link',
        method: 'post',
        body: { funcionarioId: 'func-1', reason: 'Gerar link de acesso' },
        serviceMethods: [superAdminService.getTenantDetails, passwordResetService.sendResetEmail, auditService.log],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/mark-as-demo',
        method: 'post',
        body: { reason: 'Marcacao operacional de demo' },
        serviceMethods: [superAdminService.markAsDemo],
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/unmark-as-demo',
        method: 'post',
        body: { reason: 'Remocao operacional de demo' },
        serviceMethods: [superAdminService.unmarkAsDemo],
      },
    ];

    const sensitiveSideEffectMocks = [
      superAdminService.suspendTenant,
      superAdminService.reactivateTenant,
      superAdminService.changeTenantPlan,
      superAdminService.updateTenant,
      superAdminService.updateEmpresaByTenantId,
      superAdminService.resetAdminPassword,
      superAdminService.getTenantDetails,
      superAdminService.markAsDemo,
      superAdminService.unmarkAsDemo,
      emailService.sendWelcomeEmail,
      passwordResetService.sendResetEmail,
      auditService.log,
    ];

    it.each(sensitiveActionRoutes)('$method $path returns 401 without JWT before service calls', async ({ path, method, body }) => {
      await (request(app.getHttpServer()) as any)[method](path)
        .send(body)
        .expect(401);

      for (const serviceMethod of sensitiveSideEffectMocks) {
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it.each(sensitiveActionRoutes)('$method $path returns 401 with invalid JWT before service calls', async ({ path, method, body }) => {
      await (request(app.getHttpServer()) as any)[method](path)
        .set('Authorization', 'Bearer invalid')
        .send(body)
        .expect(401);

      for (const serviceMethod of sensitiveSideEffectMocks) {
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it.each(sensitiveActionRoutes)('$method $path returns 403 for tenant roles before service calls', async ({ path, method, body }) => {
      for (const token of ['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom']) {
        jest.clearAllMocks();
        await (request(app.getHttpServer()) as any)[method](path)
          .set('Authorization', `Bearer ${token}`)
          .send(body)
          .expect(403);

        for (const serviceMethod of sensitiveSideEffectMocks) {
          expect(serviceMethod).not.toHaveBeenCalled();
        }
      }
    });

    it('POST /super-admin/tenants/:id/suspend keeps id, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { id: tenantId, status: 'SUSPENSO' };
      superAdminService.suspendTenant.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/suspend`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ reason: 'Motivo valido para suspender' })
        .expect(201);

      expect(res.body).toEqual(response);
      expect(superAdminService.suspendTenant).toHaveBeenCalledWith(
        tenantId,
        'Motivo valido para suspender',
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
    });

    it('POST /super-admin/tenants/:id/reactivate keeps id, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { id: tenantId, status: 'ATIVO' };
      superAdminService.reactivateTenant.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/reactivate`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ reason: 'Motivo valido para reativar' })
        .expect(201);

      expect(res.body).toEqual(response);
      expect(superAdminService.reactivateTenant).toHaveBeenCalledWith(
        tenantId,
        'Motivo valido para reativar',
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
    });

    it('PATCH /super-admin/tenants/:id/plan keeps id, plan, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const body = { plano: 'PRO', reason: 'Alteracao de plano solicitada pelo cliente' };
      const response = { id: tenantId, plano: body.plano, status: 'ATIVO' };
      superAdminService.changeTenantPlan.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .patch(`/super-admin/tenants/${tenantId}/plan`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.changeTenantPlan).toHaveBeenCalledWith(
        tenantId,
        body.plano,
        body.reason,
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
      expect(provisioningService.provisionTenant).not.toHaveBeenCalled();
      expect(tenantDeletionService.executeHardDelete).not.toHaveBeenCalled();
      expect(emailService.sendWelcomeEmail).not.toHaveBeenCalled();
      expect(passwordResetService.sendResetEmail).not.toHaveBeenCalled();
    });

    it('PUT /super-admin/tenants/:id keeps id, body, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const body = { nome: 'Tenant Atualizado', cnpj: '12345678000190', config: { tema: 'claro' }, reason: 'Ajuste cadastral' };
      const response = { id: tenantId, nome: body.nome };
      superAdminService.updateTenant.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .put(`/super-admin/tenants/${tenantId}`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.updateTenant).toHaveBeenCalledWith(
        tenantId,
        { nome: body.nome, cnpj: body.cnpj, config: body.config },
        body.reason,
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
    });

    it('PATCH /super-admin/tenants/:id/empresa keeps id, body, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const body = { nomeFantasia: 'Tenant Atualizado', telefone: '11999999999', reason: 'Ajuste da empresa' };
      const response = { id: 'empresa-1', nomeFantasia: body.nomeFantasia };
      superAdminService.updateEmpresaByTenantId.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .patch(`/super-admin/tenants/${tenantId}/empresa`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(200);

      expect(res.body).toEqual(response);
      expect(superAdminService.updateEmpresaByTenantId).toHaveBeenCalledWith(
        tenantId,
        { nomeFantasia: body.nomeFantasia, telefone: body.telefone },
        body.reason,
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
    });

    it('POST /super-admin/tenants/:id/reset-admin-password keeps id, password, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { success: true };
      superAdminService.resetAdminPassword.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/reset-admin-password`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ novaSenha: 'NovaSenha123', reason: 'Solicitacao do cliente' })
        .expect(201);

      expect(res.body).toEqual(response);
      expect(superAdminService.resetAdminPassword).toHaveBeenCalledWith(
        tenantId,
        'NovaSenha123',
        'Solicitacao do cliente',
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
      expect(passwordResetService.sendResetEmail).not.toHaveBeenCalled();
    });

    it('POST /super-admin/tenants/:id/resend-welcome-email keeps email payload, audit and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const details = {
        id: tenantId,
        nome: 'Tenant One',
        slug: 'tenant-one',
        admin: { id: 'func-1', nome: 'Admin One', email: 'admin@example.com' },
      };
      superAdminService.getTenantDetails.mockResolvedValueOnce(details);
      emailService.sendWelcomeEmail.mockResolvedValueOnce({ status: 'sent' });

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/resend-welcome-email`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ reason: 'Reenvio solicitado' })
        .expect(201);

      expect(res.body).toEqual({ success: true, emailStatus: 'sent' });
      expect(superAdminService.getTenantDetails).toHaveBeenCalledWith(tenantId);
      expect(emailService.sendWelcomeEmail).toHaveBeenCalledWith({
        to: details.admin.email,
        nomeEstabelecimento: details.nome,
        slug: details.slug,
        nomeAdmin: details.admin.nome,
      });
      expect(auditService.log).toHaveBeenCalledWith(expect.objectContaining({
        entityId: tenantId,
        reason: 'Reenvio solicitado',
        tenantId,
        funcionarioEmail: 'super_admin@example.com',
      }));
    });

    it('POST /super-admin/tenants/:id/generate-password-link keeps target, audit and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const details = {
        id: tenantId,
        nome: 'Tenant One',
        slug: 'tenant-one',
        admin: { id: 'admin-default', nome: 'Admin One', email: 'admin@example.com' },
      };
      superAdminService.getTenantDetails.mockResolvedValueOnce(details);
      passwordResetService.sendResetEmail.mockResolvedValueOnce({ url: 'https://reset.test/setup', emailSent: true });

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/generate-password-link`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ funcionarioId: 'func-1', reason: 'Gerar link de acesso' })
        .expect(201);

      expect(res.body).toEqual({ success: true, url: 'https://reset.test/setup', emailSent: true });
      expect(superAdminService.getTenantDetails).toHaveBeenCalledWith(tenantId);
      expect(passwordResetService.sendResetEmail).toHaveBeenCalledWith('func-1', expect.any(String));
      expect(auditService.log).toHaveBeenCalledWith(expect.objectContaining({
        entityId: 'func-1',
        reason: 'Gerar link de acesso',
        tenantId,
        funcionarioEmail: 'super_admin@example.com',
      }));
      expect(emailService.sendWelcomeEmail).not.toHaveBeenCalled();
    });

    it('POST /super-admin/tenants/:id/mark-as-demo keeps id, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { id: tenantId, tipo: 'DEMO_INTERNAL' };
      superAdminService.markAsDemo.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/mark-as-demo`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ reason: 'Marcacao operacional de demo' })
        .expect(201);

      expect(res.body).toEqual(response);
      expect(superAdminService.markAsDemo).toHaveBeenCalledWith(
        tenantId,
        'Marcacao operacional de demo',
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
    });

    it('POST /super-admin/tenants/:id/unmark-as-demo keeps id, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { id: tenantId, tipo: 'NORMAL' };
      superAdminService.unmarkAsDemo.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/unmark-as-demo`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ reason: 'Remocao operacional de demo' })
        .expect(201);

      expect(res.body).toEqual(response);
      expect(superAdminService.unmarkAsDemo).toHaveBeenCalledWith(
        tenantId,
        'Remocao operacional de demo',
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
    });

    const trialLifecycleRoutes: Array<{
      path: string;
      body: Record<string, unknown>;
      serviceMethod: jest.Mock;
    }> = [
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/extend-trial',
        body: { days: 7, reason: 'Extensao solicitada pelo cliente' },
        serviceMethod: superAdminService.extendTrial,
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/end-trial',
        body: { reason: 'Encerramento manual do trial' },
        serviceMethod: superAdminService.endTrial,
      },
      {
        path: '/super-admin/tenants/11111111-1111-4111-8111-111111111111/suspend-by-trial',
        body: { reason: 'Trial expirado confirmado' },
        serviceMethod: superAdminService.suspendByTrial,
      },
    ];

    const trialLifecycleSideEffectMocks = [
      superAdminService.extendTrial,
      superAdminService.endTrial,
      superAdminService.suspendByTrial,
      auditService.log,
    ];

    it.each(trialLifecycleRoutes)('POST $path returns 401 without JWT before service calls', async ({ path, body }) => {
      await request(app.getHttpServer())
        .post(path)
        .send(body)
        .expect(401);

      for (const serviceMethod of trialLifecycleSideEffectMocks) {
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it.each(trialLifecycleRoutes)('POST $path returns 401 with invalid JWT before service calls', async ({ path, body }) => {
      await request(app.getHttpServer())
        .post(path)
        .set('Authorization', 'Bearer invalid')
        .send(body)
        .expect(401);

      for (const serviceMethod of trialLifecycleSideEffectMocks) {
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it.each(trialLifecycleRoutes)('POST $path returns 403 for tenant roles before service calls', async ({ path, body }) => {
      for (const token of ['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom']) {
        jest.clearAllMocks();
        await request(app.getHttpServer())
          .post(path)
          .set('Authorization', `Bearer ${token}`)
          .send(body)
          .expect(403);

        for (const serviceMethod of trialLifecycleSideEffectMocks) {
          expect(serviceMethod).not.toHaveBeenCalled();
        }
      }
    });

    it('POST /super-admin/tenants/:id/extend-trial keeps id, days, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { id: tenantId, trialExtended: true, days: 7 };
      superAdminService.extendTrial.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/extend-trial`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ days: 7, reason: 'Extensao solicitada pelo cliente' })
        .expect(201);

      expect(res.body).toEqual(response);
      expect(superAdminService.extendTrial).toHaveBeenCalledWith(
        tenantId,
        7,
        'Extensao solicitada pelo cliente',
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('POST /super-admin/tenants/:id/end-trial keeps id, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { id: tenantId, status: 'INATIVO' };
      superAdminService.endTrial.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/end-trial`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ reason: 'Encerramento manual do trial' })
        .expect(201);

      expect(res.body).toEqual(response);
      expect(superAdminService.endTrial).toHaveBeenCalledWith(
        tenantId,
        'Encerramento manual do trial',
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('POST /super-admin/tenants/:id/suspend-by-trial keeps id, reason, actor and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { id: tenantId, status: 'SUSPENSO' };
      superAdminService.suspendByTrial.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/suspend-by-trial`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ reason: 'Trial expirado confirmado' })
        .expect(201);

      expect(res.body).toEqual(response);
      expect(superAdminService.suspendByTrial).toHaveBeenCalledWith(
        tenantId,
        'Trial expirado confirmado',
        expect.objectContaining({ id: 'super_admin-1', email: 'super_admin@example.com' }),
      );
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it.each([
      ['/super-admin/operations/deploy-status', operationsService.getDeployStatus],
      ['/super-admin/operations/infra-status', operationsService.getInfraStatus],
      ['/super-admin/operations/smoke-status', operationsService.getSmokeStatus],
      ['/super-admin/operations/overview', operationsService.getOverview],
    ])('%s returns 403 for tenant roles before service calls', async (path, serviceMethod) => {
      for (const token of ['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom']) {
        jest.clearAllMocks();
        await request(app.getHttpServer())
          .get(path)
          .set('Authorization', `Bearer ${token}`)
          .expect(403);
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it.each([
      ['/super-admin/client-errors', 'get', clientErrorsService.listAll],
      ['/super-admin/client-errors/11111111-1111-4111-8111-111111111111', 'get', clientErrorsService.getOne],
      ['/super-admin/client-errors/11111111-1111-4111-8111-111111111111/link-ticket', 'post', clientErrorsService.linkToTicket],
      ['/super-admin/tenants/11111111-1111-4111-8111-111111111111/client-errors', 'get', clientErrorsService.listByTenant],
    ])('%s returns 403 for tenant roles before client error service calls', async (path, method, serviceMethod) => {
      for (const token of ['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom']) {
        jest.clearAllMocks();
        await (request(app.getHttpServer()) as any)[method](path)
          .set('Authorization', `Bearer ${token}`)
          .send(method === 'post' ? { ticketId: 'ticket-1' } : undefined)
          .expect(403);
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it('POST /super-admin/client-errors/:id/link-ticket keeps the current service payload for SUPER_ADMIN', async () => {
      const errorId = '11111111-1111-4111-8111-111111111111';

      await request(app.getHttpServer())
        .post(`/super-admin/client-errors/${errorId}/link-ticket`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ ticketId: 'ticket-1' })
        .expect(200);

      expect(clientErrorsService.linkToTicket).toHaveBeenCalledTimes(1);
      expect(clientErrorsService.linkToTicket).toHaveBeenCalledWith(errorId, 'ticket-1', null);
    });

    it('GET /super-admin/tenants/:tenantId/client-errors keeps tenant id and query payload for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';

      await request(app.getHttpServer())
        .get(`/super-admin/tenants/${tenantId}/client-errors`)
        .query({ severity: 'critical', page: '2' })
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(clientErrorsService.listByTenant).toHaveBeenCalledTimes(1);
      expect(clientErrorsService.listByTenant).toHaveBeenCalledWith(
        tenantId,
        expect.objectContaining({ severity: 'critical', page: '2' }),
      );
    });

    it('GET /super-admin/incidents returns 401 without JWT before service calls', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/incidents')
        .expect(401);

      expect(incidentsService.findAll).not.toHaveBeenCalled();
    });

    it('GET /super-admin/incidents returns 401 with invalid JWT before service calls', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/incidents')
        .set('Authorization', 'Bearer invalid')
        .expect(401);

      expect(incidentsService.findAll).not.toHaveBeenCalled();
    });

    it.each(['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom'])(
      'GET /super-admin/incidents returns 403 for %s before service calls',
      async (token) => {
        await request(app.getHttpServer())
          .get('/super-admin/incidents')
          .set('Authorization', `Bearer ${token}`)
          .expect(403);

        expect(incidentsService.findAll).not.toHaveBeenCalled();
      },
    );

    it('GET /super-admin/incidents keeps query payload and response for SUPER_ADMIN', async () => {
      const response = { items: [], total: 0, page: 1, limit: 20 };
      incidentsService.findAll.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get('/super-admin/incidents')
        .query({ status: 'open', severity: 'critical', page: '2' })
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(incidentsService.findAll).toHaveBeenCalledTimes(1);
      expect(incidentsService.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'open', severity: 'critical', page: '2' }),
      );
    });

    it('POST /super-admin/incidents/:id/resolve returns 401 without JWT before service calls', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/incidents/11111111-1111-4111-8111-111111111111/resolve')
        .send({ reason: 'corrigido' })
        .expect(401);

      expect(incidentsService.resolve).not.toHaveBeenCalled();
    });

    it('POST /super-admin/incidents/:id/resolve returns 401 with invalid JWT before service calls', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/incidents/11111111-1111-4111-8111-111111111111/resolve')
        .set('Authorization', 'Bearer invalid')
        .send({ reason: 'corrigido' })
        .expect(401);

      expect(incidentsService.resolve).not.toHaveBeenCalled();
    });

    it.each(['fake-admin', 'fake-gerente'])(
      'POST /super-admin/incidents/:id/resolve returns 403 for %s before service calls',
      async (token) => {
        await request(app.getHttpServer())
          .post('/super-admin/incidents/11111111-1111-4111-8111-111111111111/resolve')
          .set('Authorization', `Bearer ${token}`)
          .send({ reason: 'corrigido' })
          .expect(403);

        expect(incidentsService.resolve).not.toHaveBeenCalled();
      },
    );

    it('POST /super-admin/incidents/:id/resolve keeps id, reason, actor and response for SUPER_ADMIN', async () => {
      const incidentId = '11111111-1111-4111-8111-111111111111';
      const response = { id: incidentId, status: 'resolved' };
      incidentsService.resolve.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/incidents/${incidentId}/resolve`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ reason: 'corrigido' })
        .expect(201);

      expect(res.body).toEqual(response);
      expect(incidentsService.resolve).toHaveBeenCalledTimes(1);
      expect(incidentsService.resolve).toHaveBeenCalledWith(incidentId, 'corrigido', {
        id: 'super_admin-1',
        email: 'super_admin@example.com',
      });
    });

    it.each(['fake-admin', 'fake-gerente'])(
      'PATCH /super-admin/incidents/:id/publish returns 403 for %s before service calls',
      async (token) => {
        await request(app.getHttpServer())
          .patch('/super-admin/incidents/11111111-1111-4111-8111-111111111111/publish')
          .set('Authorization', `Bearer ${token}`)
          .send({
            isPublic: true,
            publicTitle: 'Instabilidade na API',
            publicMessage: 'Estamos investigando.',
          })
          .expect(403);

        expect(incidentsService.publishIncident).not.toHaveBeenCalled();
      },
    );

    it('PATCH /super-admin/incidents/:id/publish keeps id, body, actor and response for SUPER_ADMIN', async () => {
      const incidentId = '11111111-1111-4111-8111-111111111111';
      const body = {
        isPublic: true,
        publicTitle: 'Instabilidade na API',
        publicMessage: 'Estamos investigando.',
        publicStatus: 'investigating',
      };
      const response = { id: incidentId, ...body };
      incidentsService.publishIncident.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .patch(`/super-admin/incidents/${incidentId}/publish`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(200);

      expect(res.body).toEqual(response);
      expect(incidentsService.publishIncident).toHaveBeenCalledTimes(1);
      expect(incidentsService.publishIncident).toHaveBeenCalledWith(incidentId, body, {
        id: 'super_admin-1',
        email: 'super_admin@example.com',
      });
    });

    it.each(['fake-admin', 'fake-gerente'])(
      'POST /super-admin/incidents/bulk/resolve returns 403 for %s before service calls',
      async (token) => {
        await request(app.getHttpServer())
          .post('/super-admin/incidents/bulk/resolve')
          .set('Authorization', `Bearer ${token}`)
          .send({
            ids: [
              '11111111-1111-4111-8111-111111111111',
              '22222222-2222-4222-8222-222222222222',
            ],
            reason: 'corrigido em lote',
          })
          .expect(403);

        expect(incidentsService.bulkResolve).not.toHaveBeenCalled();
      },
    );

    it('POST /super-admin/incidents/bulk/resolve keeps ids, reason, actor and response for SUPER_ADMIN', async () => {
      const body = {
        ids: [
          '11111111-1111-4111-8111-111111111111',
          '22222222-2222-4222-8222-222222222222',
        ],
        reason: 'corrigido em lote',
      };
      const response = {
        success: true,
        action: 'resolve',
        requested: 2,
        affected: 2,
        skipped: 0,
        ids: body.ids,
        message: '2 incidente(s) resolvido(s) com sucesso.',
      };
      incidentsService.bulkResolve.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post('/super-admin/incidents/bulk/resolve')
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(201);

      expect(res.body).toEqual(response);
      expect(incidentsService.bulkResolve).toHaveBeenCalledTimes(1);
      expect(incidentsService.bulkResolve).toHaveBeenCalledWith(body.ids, body.reason, {
        id: 'super_admin-1',
        email: 'super_admin@example.com',
      });
    });

    it.each(['fake-admin', 'fake-gerente'])(
      'POST /super-admin/incidents/from-client-error/:clientErrorId returns 403 for %s before service calls',
      async (token) => {
        await request(app.getHttpServer())
          .post('/super-admin/incidents/from-client-error/33333333-3333-4333-8333-333333333333')
          .set('Authorization', `Bearer ${token}`)
          .expect(403);

        expect(incidentsService.createFromClientError).not.toHaveBeenCalled();
      },
    );

    it('POST /super-admin/incidents/from-client-error/:clientErrorId keeps id, actor and response for SUPER_ADMIN', async () => {
      const clientErrorId = '33333333-3333-4333-8333-333333333333';
      const result = {
        incident: { id: '44444444-4444-4444-8444-444444444444' },
        created: true,
      };
      incidentsService.createFromClientError.mockResolvedValueOnce(result);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/incidents/from-client-error/${clientErrorId}`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(201);

      expect(res.body).toEqual({
        ...result,
        message: 'Incidente criado com sucesso a partir do erro.',
      });
      expect(incidentsService.createFromClientError).toHaveBeenCalledTimes(1);
      expect(incidentsService.createFromClientError).toHaveBeenCalledWith(clientErrorId, {
        id: 'super_admin-1',
        email: 'super_admin@example.com',
      });
    });

    it('GET /super-admin/platform-health returns 403 for ADMIN before service calls', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/platform-health')
        .set('Authorization', 'Bearer fake-admin')
        .expect(403);

      expect(backupMonitorService.getCurrentStatus).not.toHaveBeenCalled();
      expect(incidentsService.getPlatformHealth).not.toHaveBeenCalled();
    });

    it('GET /super-admin/platform-health keeps backup projection and response for SUPER_ADMIN', async () => {
      const response = {
        overallStatus: 'ok',
        checkedAt: '2026-05-30T12:00:00Z',
        services: [{ service: 'backup', status: 'ok', message: 'Backup status: ok' }],
        openIncidents: 0,
        criticalClientErrorsLastHour: 0,
        criticalTicketsOpen: 0,
      };
      incidentsService.getPlatformHealth.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get('/super-admin/platform-health')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(backupMonitorService.getCurrentStatus).toHaveBeenCalledTimes(1);
      expect(incidentsService.getPlatformHealth).toHaveBeenCalledTimes(1);
      expect(incidentsService.getPlatformHealth).toHaveBeenCalledWith({
        status: 'ok',
        message: 'Backup status: ok',
        lastBackupAt: undefined,
        ageHours: undefined,
        warnings: [],
        restoreTestStatus: 'not_configured',
      });
    });

    it('GET /super-admin/backups returns 401 without JWT before service calls', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/backups')
        .expect(401);

      expect(backupMonitorService.listBackupRecords).not.toHaveBeenCalled();
    });

    it('GET /super-admin/backups returns 401 with invalid JWT before service calls', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/backups')
        .set('Authorization', 'Bearer invalid')
        .expect(401);

      expect(backupMonitorService.listBackupRecords).not.toHaveBeenCalled();
    });

    it.each(['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom'])(
      'GET /super-admin/backups returns 403 for %s before service calls',
      async (token) => {
        await request(app.getHttpServer())
          .get('/super-admin/backups')
          .query({ status: 'valid', page: '2' })
          .set('Authorization', `Bearer ${token}`)
          .expect(403);

        expect(backupMonitorService.listBackupRecords).not.toHaveBeenCalled();
      },
    );

    it('GET /super-admin/backups keeps query payload and response for SUPER_ADMIN', async () => {
      const response = { items: [{ id: 'backup-1' }], total: 1, page: 2, limit: 10 };
      backupMonitorService.listBackupRecords.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get('/super-admin/backups')
        .query({ status: 'valid', page: '2', limit: '10' })
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(backupMonitorService.listBackupRecords).toHaveBeenCalledTimes(1);
      expect(backupMonitorService.listBackupRecords).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'valid', page: '2', limit: '10' }),
      );
    });

    it.each(['fake-admin', 'fake-gerente'])(
      'GET /super-admin/backups/records/:id returns 403 for %s before service calls',
      async (token) => {
        await request(app.getHttpServer())
          .get('/super-admin/backups/records/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
          .set('Authorization', `Bearer ${token}`)
          .expect(403);

        expect(backupMonitorService.getBackupRecordView).not.toHaveBeenCalled();
      },
    );

    it('GET /super-admin/backups/records/:id keeps id and response for SUPER_ADMIN', async () => {
      const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const response = { id, fileName: 'backup.sql' };
      backupMonitorService.getBackupRecordView.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get(`/super-admin/backups/records/${id}`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(backupMonitorService.getBackupRecordView).toHaveBeenCalledTimes(1);
      expect(backupMonitorService.getBackupRecordView).toHaveBeenCalledWith(id);
    });

    it.each(['fake-admin', 'fake-gerente'])(
      'POST /super-admin/backups/records/:id/validate returns 403 for %s before service and audit calls',
      async (token) => {
        await request(app.getHttpServer())
          .post('/super-admin/backups/records/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/validate')
          .set('Authorization', `Bearer ${token}`)
          .expect(403);

        expect(backupMonitorService.getBackupRecord).not.toHaveBeenCalled();
        expect(backupMonitorService.validateBackupFile).not.toHaveBeenCalled();
        expect(auditService.log).not.toHaveBeenCalled();
      },
    );

    it('POST /super-admin/backups/records/:id/validate keeps id, safe file and response for SUPER_ADMIN', async () => {
      const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const record = { id, fileName: 'backup.sql' };
      const response = { fileName: 'backup.sql', integrityStatus: 'valid' };
      backupMonitorService.getBackupRecord.mockResolvedValueOnce(record);
      backupMonitorService.validateBackupFile.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/backups/records/${id}/validate`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(201);

      expect(res.body).toEqual(response);
      expect(backupMonitorService.getBackupRecord).toHaveBeenCalledTimes(1);
      expect(backupMonitorService.getBackupRecord).toHaveBeenCalledWith(id);
      expect(backupMonitorService.validateBackupFile).toHaveBeenCalledTimes(1);
      expect(backupMonitorService.validateBackupFile).toHaveBeenCalledWith('backup.sql');
      expect(auditService.log).toHaveBeenCalledTimes(1);
    });

    it('GET /super-admin/backups/restore-test/status returns 403 for ADMIN before service calls', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/backups/restore-test/status')
        .set('Authorization', 'Bearer fake-admin')
        .expect(403);

      expect(restoreTestService.getLastResult).not.toHaveBeenCalled();
    });

    it('GET /super-admin/backups/restore-test/status keeps response for SUPER_ADMIN', async () => {
      const response = { status: 'passed', triggeredBy: 'manual' };
      restoreTestService.getLastResult.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get('/super-admin/backups/restore-test/status')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(restoreTestService.getLastResult).toHaveBeenCalledTimes(1);
    });

    it.each(['fake-admin', 'fake-gerente'])(
      'POST /super-admin/backups/restore-test/run returns 403 for %s before service, audit and incident calls',
      async (token) => {
        await request(app.getHttpServer())
          .post('/super-admin/backups/restore-test/run')
          .set('Authorization', `Bearer ${token}`)
          .send({ requestedBy: 'test' })
          .expect(403);

        expect(restoreTestService.runRestoreTest).not.toHaveBeenCalled();
        expect(auditService.log).not.toHaveBeenCalled();
        expect(incidentsService.autoCreateOrUpdate).not.toHaveBeenCalled();
      },
    );

    it('POST /super-admin/backups/restore-test/run keeps current manual trigger and response for SUPER_ADMIN', async () => {
      const response = { status: 'passed', durationMs: 1000 };
      restoreTestService.runRestoreTest.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post('/super-admin/backups/restore-test/run')
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ requestedBy: 'test' })
        .expect(201);

      expect(res.body).toEqual(response);
      expect(restoreTestService.runRestoreTest).toHaveBeenCalledTimes(1);
      expect(restoreTestService.runRestoreTest).toHaveBeenCalledWith('manual');
      expect(auditService.log).toHaveBeenCalledTimes(2);
      expect(incidentsService.autoCreateOrUpdate).not.toHaveBeenCalled();
    });

    it.each(['fake-admin', 'fake-gerente'])(
      'POST /super-admin/backups/scan returns 403 for %s before service, audit, incident and alert calls',
      async (token) => {
        await request(app.getHttpServer())
          .post('/super-admin/backups/scan')
          .set('Authorization', `Bearer ${token}`)
          .expect(403);

        expect(backupMonitorService.scanBackupDirectory).not.toHaveBeenCalled();
        expect(auditService.log).not.toHaveBeenCalled();
        expect(incidentsService.autoCreateOrUpdate).not.toHaveBeenCalled();
        expect(alertService.alert).not.toHaveBeenCalled();
      },
    );

    it('POST /super-admin/backups/scan keeps mocked result and avoids incident/alert side effects for SUPER_ADMIN ok scan', async () => {
      const response = { status: 'ok', reason: 'ok', scanned: 1, missing: 0 };
      backupMonitorService.scanBackupDirectory.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post('/super-admin/backups/scan')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(201);

      expect(res.body).toEqual(response);
      expect(backupMonitorService.scanBackupDirectory).toHaveBeenCalledTimes(1);
      expect(auditService.log).toHaveBeenCalledTimes(2);
      expect(incidentsService.autoCreateOrUpdate).not.toHaveBeenCalled();
      expect(alertService.alert).not.toHaveBeenCalled();
    });

    it('POST /super-admin/backups/cleanup/preview returns 403 for ADMIN before service, audit and cleanup calls', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/backups/cleanup/preview')
        .set('Authorization', 'Bearer fake-admin')
        .send({ olderThanDays: 30, keepLast: 1 })
        .expect(403);

      expect(backupMonitorService.previewCleanup).not.toHaveBeenCalled();
      expect(backupMonitorService.executeCleanup).not.toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('POST /super-admin/backups/cleanup/preview keeps policy and never executes cleanup for SUPER_ADMIN', async () => {
      const policy = { olderThanDays: 30, keepLast: 1, includeWarning: false, includeCritical: false };
      const response = { candidatos: [], quantidade: 0, espacoLiberavelBytes: 0 };
      backupMonitorService.previewCleanup.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post('/super-admin/backups/cleanup/preview')
        .set('Authorization', 'Bearer fake-super-admin')
        .send(policy)
        .expect(201);

      expect(res.body).toEqual(response);
      expect(backupMonitorService.previewCleanup).toHaveBeenCalledTimes(1);
      expect(backupMonitorService.previewCleanup).toHaveBeenCalledWith(policy);
      expect(backupMonitorService.executeCleanup).not.toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledTimes(1);
    });

    it('GET /super-admin/support/tickets returns 401 without JWT', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/support/tickets')
        .expect(401);

      expect(supportService.listAllTickets).not.toHaveBeenCalled();
    });

    it('GET /super-admin/support/tickets returns 403 for ADMIN before service calls', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/support/tickets')
        .set('Authorization', 'Bearer fake-admin')
        .expect(403);

      expect(supportService.listAllTickets).not.toHaveBeenCalled();
    });

    it('GET /super-admin/support/tickets keeps query payload and response for SUPER_ADMIN', async () => {
      const response = { data: [], total: 0, page: 1, limit: 20 };
      supportService.listAllTickets.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get('/super-admin/support/tickets')
        .query({ status: 'open', page: '2' })
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(supportService.listAllTickets).toHaveBeenCalledTimes(1);
      expect(supportService.listAllTickets).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'open', page: '2' }),
      );
    });

    it('POST /super-admin/support/tickets/:id/resolve returns 401 without JWT', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/support/tickets/11111111-1111-4111-8111-111111111111/resolve')
        .send({ reason: 'done' })
        .expect(401);

      expect(supportService.resolveTicket).not.toHaveBeenCalled();
    });

    it.each(['fake-admin', 'fake-gerente'])(
      'POST /super-admin/support/tickets/:id/resolve returns 403 for %s before service calls',
      async (token) => {
        await request(app.getHttpServer())
          .post('/super-admin/support/tickets/11111111-1111-4111-8111-111111111111/resolve')
          .set('Authorization', `Bearer ${token}`)
          .send({ reason: 'done' })
          .expect(403);

        expect(supportService.resolveTicket).not.toHaveBeenCalled();
      },
    );

    it('POST /super-admin/support/tickets/:id/resolve keeps arguments for SUPER_ADMIN', async () => {
      const ticketId = '11111111-1111-4111-8111-111111111111';
      const response = { id: ticketId, status: 'resolved' };
      supportService.resolveTicket.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/support/tickets/${ticketId}/resolve`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send({ reason: 'done' })
        .expect(200);

      expect(res.body).toEqual(response);
      expect(supportService.resolveTicket).toHaveBeenCalledTimes(1);
      expect(supportService.resolveTicket).toHaveBeenCalledWith(ticketId, 'done', {
        adminId: 'super_admin-1',
        email: 'super_admin@example.com',
      });
    });

    it('GET /super-admin/support/tickets/:id/attachments/:attachmentId/download returns 403 for ADMIN before service calls', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/support/tickets/11111111-1111-4111-8111-111111111111/attachments/22222222-2222-4222-8222-222222222222/download')
        .set('Authorization', 'Bearer fake-admin')
        .expect(403);

      expect(supportAttachmentService.getDownloadUrl).not.toHaveBeenCalled();
    });

    it('GET /super-admin/support/tickets/:id/attachments/:attachmentId/download keeps arguments for SUPER_ADMIN', async () => {
      const ticketId = '11111111-1111-4111-8111-111111111111';
      const attachmentId = '22222222-2222-4222-8222-222222222222';
      const response = {
        signedUrl: 'https://signed-url.example.com/file',
        originalFileName: 'screenshot.png',
        mimeType: 'image/png',
      };
      supportAttachmentService.getDownloadUrl.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get(`/super-admin/support/tickets/${ticketId}/attachments/${attachmentId}/download`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(supportAttachmentService.getDownloadUrl).toHaveBeenCalledTimes(1);
      expect(supportAttachmentService.getDownloadUrl).toHaveBeenCalledWith(ticketId, attachmentId, {
        id: 'super_admin-1',
        email: 'super_admin@example.com',
        role: 'SUPER_ADMIN',
      });
    });

    it.each([
      ['/super-admin/notifications', 'get', notificationService.listAll],
      ['/super-admin/notifications/unread-count', 'get', notificationService.countUnread],
      ['/super-admin/notifications/11111111-1111-4111-8111-111111111111/read', 'post', notificationService.markRead],
      ['/super-admin/notifications/read-all', 'post', notificationService.markAllRead],
    ])('%s returns 403 for tenant roles before notification service calls', async (path, method, serviceMethod) => {
      for (const token of ['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom']) {
        jest.clearAllMocks();
        await (request(app.getHttpServer()) as any)[method](path)
          .set('Authorization', `Bearer ${token}`)
          .expect(403);
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it('GET /super-admin/notifications keeps current default pagination arguments for SUPER_ADMIN', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/notifications')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(notificationService.listAll).toHaveBeenCalledWith(1, 50);
    });

    it('POST /super-admin/notifications/:id/read keeps current id argument for SUPER_ADMIN', async () => {
      const id = '11111111-1111-4111-8111-111111111111';

      await request(app.getHttpServer())
        .post(`/super-admin/notifications/${id}/read`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(notificationService.markRead).toHaveBeenCalledWith(id);
    });

    it('POST /super-admin/notifications/read-all calls markAllRead without arguments for SUPER_ADMIN', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/notifications/read-all')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(notificationService.markAllRead).toHaveBeenCalledWith();
    });

    it.each([
      ['/super-admin/leads', 'get', commercialLeadService.findAll],
      ['/super-admin/leads/metrics', 'get', commercialLeadService.getMetrics],
      ['/super-admin/leads/11111111-1111-4111-8111-111111111111', 'get', commercialLeadService.findOne],
      ['/super-admin/leads/11111111-1111-4111-8111-111111111111/status', 'patch', commercialLeadService.updateStatus],
    ])('%s returns 403 for tenant roles before commercial lead service calls', async (path, method, serviceMethod) => {
      for (const token of ['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom']) {
        jest.clearAllMocks();
        await (request(app.getHttpServer()) as any)[method](path)
          .set('Authorization', `Bearer ${token}`)
          .send(method === 'patch' ? { status: 'CONTACTED', notes: 'Ligar amanhã' } : undefined)
          .expect(403);
        expect(serviceMethod).not.toHaveBeenCalled();
      }
    });

    it('GET /super-admin/leads keeps query payload for SUPER_ADMIN', async () => {
      await request(app.getHttpServer())
        .get('/super-admin/leads')
        .query({ status: 'NEW', page: '2' })
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(commercialLeadService.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'NEW', page: '2' }),
      );
    });

    it('GET /super-admin/leads/:id keeps id argument for SUPER_ADMIN', async () => {
      const id = '11111111-1111-4111-8111-111111111111';

      await request(app.getHttpServer())
        .get(`/super-admin/leads/${id}`)
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(commercialLeadService.findOne).toHaveBeenCalledWith(id);
    });

    it('PATCH /super-admin/leads/:id/status keeps id and body payload for SUPER_ADMIN', async () => {
      const id = '11111111-1111-4111-8111-111111111111';
      const body = { status: 'CONTACTED', notes: 'Ligar amanhã' };

      await request(app.getHttpServer())
        .patch(`/super-admin/leads/${id}/status`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(200);

      expect(commercialLeadService.updateStatus).toHaveBeenCalledWith(id, body);
    });

    it.each([
      ['fake-admin'],
      ['fake-gerente'],
      ['fake-caixa'],
      ['fake-garcom'],
    ])('GET /super-admin/tenants/:tenantId/timeline returns 403 for %s before service calls', async (token) => {
      await request(app.getHttpServer())
        .get('/super-admin/tenants/11111111-1111-4111-8111-111111111111/timeline')
        .query({ type: 'manual_note', page: '2' })
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      expect(tenantTimelineService.listByTenant).not.toHaveBeenCalled();
    });

    it('GET /super-admin/tenants/:tenantId/timeline keeps tenant id, query and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const response = { items: [], total: 0, page: 1, limit: 50 };
      tenantTimelineService.listByTenant.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .get(`/super-admin/tenants/${tenantId}/timeline`)
        .query({ type: 'manual_note', severity: 'warning', page: '2', limit: '10' })
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual(response);
      expect(tenantTimelineService.listByTenant).toHaveBeenCalledTimes(1);
      expect(tenantTimelineService.listByTenant).toHaveBeenCalledWith(
        tenantId,
        expect.objectContaining({ type: 'manual_note', severity: 'warning', page: '2', limit: '10' }),
      );
    });

    it('POST /super-admin/tenants/:tenantId/timeline/manual-note returns 401 without JWT', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/tenants/11111111-1111-4111-8111-111111111111/timeline/manual-note')
        .send({ title: 'Nota manual' })
        .expect(401);
    });

    it('POST /super-admin/tenants/:tenantId/timeline/manual-note returns 401 with invalid JWT', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/tenants/11111111-1111-4111-8111-111111111111/timeline/manual-note')
        .set('Authorization', 'Bearer invalid')
        .send({ title: 'Nota manual' })
        .expect(401);
    });

    it.each(['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom'])(
      'POST /super-admin/tenants/:tenantId/timeline/manual-note returns 403 for %s before service and audit calls',
      async (token) => {
        await request(app.getHttpServer())
          .post('/super-admin/tenants/11111111-1111-4111-8111-111111111111/timeline/manual-note')
          .set('Authorization', `Bearer ${token}`)
          .send({ title: 'Nota manual', description: 'Contato registrado', severity: 'warning' })
          .expect(403);

        expect(tenantTimelineService.recordManualNote).not.toHaveBeenCalled();
        expect(auditService.log).not.toHaveBeenCalled();
      },
    );

    it('POST /super-admin/tenants/:tenantId/timeline/manual-note keeps tenant id, body, actor, audit log and response for SUPER_ADMIN', async () => {
      const tenantId = '11111111-1111-4111-8111-111111111111';
      const body = { title: 'Nota manual', description: 'Contato registrado', severity: 'warning' };
      const response = { id: 'event-1', tenantId, type: 'manual_note', title: body.title };
      tenantTimelineService.recordManualNote.mockResolvedValueOnce(response);

      const res = await request(app.getHttpServer())
        .post(`/super-admin/tenants/${tenantId}/timeline/manual-note`)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(body)
        .expect(201);

      expect(res.body).toEqual(response);
      expect(tenantTimelineService.recordManualNote).toHaveBeenCalledTimes(1);
      expect(tenantTimelineService.recordManualNote).toHaveBeenCalledWith(tenantId, body, {
        id: 'super_admin-1',
        email: 'super_admin@example.com',
        name: 'super_admin@example.com',
      });
      expect(auditService.log).toHaveBeenCalledTimes(1);
      expect(auditService.log).toHaveBeenCalledWith({
        action: 'MANUAL_TIMELINE_NOTE',
        entityName: 'TenantTimeline',
        entityId: tenantId,
        tenantId,
        funcionarioEmail: 'super_admin@example.com',
        actorId: 'super_admin-1',
        description: body.title,
        severity: body.severity,
        source: 'timeline',
      });
    });

    it('POST /super-admin/sentry-test/backend-error returns 401 without JWT', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/sentry-test/backend-error')
        .expect(401);

      expect(sentryService.captureJobException).not.toHaveBeenCalled();
    });

    it('POST /super-admin/sentry-test/backend-error returns 401 with invalid JWT', async () => {
      await request(app.getHttpServer())
        .post('/super-admin/sentry-test/backend-error')
        .set('Authorization', 'Bearer invalid')
        .expect(401);

      expect(sentryService.captureJobException).not.toHaveBeenCalled();
    });

    it.each(['fake-admin', 'fake-gerente', 'fake-caixa', 'fake-garcom'])(
      'POST /super-admin/sentry-test/backend-error returns 403 for %s before Sentry calls',
      async (token) => {
        process.env.SENTRY_TEST_ENDPOINT_ENABLED = 'true';

        await request(app.getHttpServer())
          .post('/super-admin/sentry-test/backend-error')
          .set('Authorization', `Bearer ${token}`)
          .expect(403);

        expect(sentryService.captureJobException).not.toHaveBeenCalled();
      },
    );

    it('POST /super-admin/sentry-test/backend-error keeps disabled flag behavior for SUPER_ADMIN', async () => {
      process.env.SENTRY_TEST_ENDPOINT_ENABLED = 'false';

      await request(app.getHttpServer())
        .post('/super-admin/sentry-test/backend-error')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(403);

      expect(sentryService.captureJobException).not.toHaveBeenCalled();
    });

    it('POST /super-admin/sentry-test/backend-error keeps enabled flag behavior for SUPER_ADMIN without real Sentry', async () => {
      process.env.SENTRY_TEST_ENDPOINT_ENABLED = 'true';

      const res = await request(app.getHttpServer())
        .post('/super-admin/sentry-test/backend-error')
        .set('Authorization', 'Bearer fake-super-admin')
        .expect(200);

      expect(res.body).toEqual({
        ok: true,
        message: 'Erro de teste disparado. Verifique Sentry → Issues.',
        sentryEnabled: false,
        hint: 'Busque por "Teste Sentry backend Pub System" no painel Sentry.',
      });
      expect(sentryService.captureJobException).toHaveBeenCalledTimes(1);
      expect(sentryService.captureJobException).toHaveBeenCalledWith(
        expect.any(Error),
        'SentryTestEndpoint',
        { tenantId: undefined },
      );
    });

    it.each(privateRoutes)('%s allows SUPER_ADMIN and calls mocked service', async (path, method, serviceMethod) => {
      await (request(app.getHttpServer()) as any)[method](path)
        .set('Authorization', 'Bearer fake-super-admin')
        .send(
          method === 'post'
            ? { ticketId: 'ticket-1' }
            : method === 'patch'
              ? { status: 'CONTACTED', notes: 'Ligar amanhã' }
              : undefined,
        )
        .expect(200);
      expect(serviceMethod).toHaveBeenCalled();
    });
  });

  it('GET /public/status remains anonymous and sanitized', async () => {
    const res = await request(app.getHttpServer()).get('/public/status').expect(200);
    const raw = JSON.stringify(res.body);

    expect(res.body.overallStatus).toBe('operational');
    expect(raw).not.toMatch(/stack|password|secret|token|tenantId|createdByEmail/i);
    expect(incidentsService.getPublicStatus).toHaveBeenCalledTimes(1);
  });

  it('GET /super-admin/backups/status currently resolves to SuperAdminController in this test module order', async () => {
    const res = await request(app.getHttpServer())
      .get('/super-admin/backups/status')
      .set('Authorization', 'Bearer fake-super-admin')
      .expect(200);

    expect(res.body.source).toBe('super-admin-controller');
    expect(superAdminService.getBackupStatus).toHaveBeenCalledTimes(1);
    expect(backupMonitorService.getCurrentStatus).not.toHaveBeenCalled();
  });
});
