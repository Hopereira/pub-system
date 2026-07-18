import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../guards/super-admin.guard';
import { SKIP_TENANT_GUARD } from '../guards/tenant.guard';
import { SuperAdminEntitlementController } from './super-admin-entitlement.controller';
import { TenantEntitlementObservabilityService } from '../services/tenant-entitlement-observability.service';
import { TenantLifecycleNotificationObservabilityService } from '../services/tenant-lifecycle-notification-observability.service';
import { TenantLifecycleNotificationOutboxService } from '../services/tenant-lifecycle-notification-outbox.service';
import { TenantLifecycleNotificationRecipientObservabilityService } from '../services/tenant-lifecycle-notification-recipient-observability.service';
import { TenantLifecycleNotificationRecipientManagementService } from '../services/tenant-lifecycle-notification-recipient-management.service';
import { TrialEndDateCleanupService, TRIAL_END_DATE_CLEANUP_CONFIRMATION } from '../services/trial-end-date-cleanup.service';
import { DemoTrialStatusRepairService, DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION } from '../services/demo-trial-status-repair.service';
import {
  TRIAL_EXPIRATION_TRANSITION_CONFIRMATION,
  TrialExpirationTransitionService,
} from '../services/trial-expiration-transition.service';
import { TenantPlano } from '../entities/tenant.entity';
import {
  LifecycleOverrideType,
  TenantEntitlementSource,
} from '../services/tenant-entitlement-resolver.service';

const TENANT_ID = '550e8400-e29b-41d4-a716-446655440001';

class FakeJwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const auth = req.headers.authorization;

    if (!auth) throw new UnauthorizedException('missing token');

    const roleByToken: Record<string, string> = {
      'Bearer super': 'SUPER_ADMIN',
      'Bearer admin': 'ADMIN',
      'Bearer gerente': 'GERENTE',
    };
    const cargo = roleByToken[auth];
    if (!cargo) throw new UnauthorizedException('invalid token');

    req.user = {
      id: `${cargo.toLowerCase()}-1`,
      sub: `${cargo.toLowerCase()}-1`,
      email: `${cargo.toLowerCase()}@example.com`,
      cargo,
    };
    return true;
  }
}

function diagnostic(overrides: Record<string, unknown> = {}) {
  return {
    tenantId: TENANT_ID,
    tenantSlug: 'pub-demo',
    tenantNome: 'Pub Demo',
    declaredPlan: TenantPlano.PRO,
    recommendedPlan: TenantPlano.PRO,
    effectivePlanForAuthorization: TenantPlano.PRO,
    source: TenantEntitlementSource.ACTIVE_SUBSCRIPTION,
    reason: 'ACTIVE_SUBSCRIPTION_WITH_VALID_PERIOD',
    isDivergent: false,
    shouldEnforce: false,
    mode: 'observe',
    subscriptionId: 'sub-1',
    currentPeriodEnd: '2026-08-14T12:00:00.000Z',
    ...overrides,
  };
}

describe('SuperAdminEntitlementController', () => {
  let app: INestApplication;
  const observabilityService = {
    getSummary: jest.fn(),
    listTenantDiagnostics: jest.fn(),
    getTenantDiagnostic: jest.fn(),
  };
  const cleanupService = {
    preview: jest.fn(),
    execute: jest.fn(),
  };
  const demoRepairService = {
    preview: jest.fn(),
    execute: jest.fn(),
  };
  const trialExpirationTransitionService = {
    preview: jest.fn(),
    execute: jest.fn(),
  };
  const lifecycleNotificationObservability = { preview: jest.fn() };
  const lifecycleNotificationOutbox = { preview: jest.fn() };
  const lifecycleNotificationRecipients = { preview: jest.fn(), managementState: jest.fn() };
  const lifecycleNotificationRecipientManagement = { assignRecipient: jest.fn(), revokeRecipient: jest.fn(), transferPrimaryOwner: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    observabilityService.getSummary.mockResolvedValue({
      mode: 'observe',
      summaryScope: 'PAGE',
      totalAnalyzed: 1,
      divergent: 0,
    });
    observabilityService.listTenantDiagnostics.mockResolvedValue({
      mode: 'observe',
      summaryScope: 'PAGE',
      items: [diagnostic()],
      page: 1,
      limit: 25,
      total: 1,
      totalAnalyzed: 1,
      filteredCount: 1,
    });
    observabilityService.getTenantDiagnostic.mockResolvedValue(diagnostic());
    cleanupService.preview.mockResolvedValue({ mode: 'dry-run', candidateCount: 0, candidates: [] });
    cleanupService.execute.mockResolvedValue({ mode: 'executed', updatedCount: 0, alreadyClean: true });
    demoRepairService.preview.mockResolvedValue({ mode: 'dry-run', candidateCount: 0, candidates: [] });
    demoRepairService.execute.mockResolvedValue({ mode: 'executed', updatedCount: 0, alreadyClean: true });
    trialExpirationTransitionService.preview.mockResolvedValue({ mode: 'dry-run', candidateCount: 0, candidates: [] });
    trialExpirationTransitionService.execute.mockResolvedValue({ mode: 'executed', updatedCount: 0, alreadyClean: true });
    lifecycleNotificationObservability.preview.mockResolvedValue({ mode: 'observe', shouldSend: false, summaryScope: 'PAGE', summary: {}, items: [] });
    lifecycleNotificationOutbox.preview.mockResolvedValue({ summaryScope: 'PAGE', summary: { total: 0, byStatus: {}, byDomain: {}, byType: {}, oldestPendingAt: null }, items: [] });
    lifecycleNotificationRecipients.preview.mockResolvedValue({ summaryScope: 'PAGE', summary: { tenantCount: 0 }, items: [] });
    lifecycleNotificationRecipients.managementState.mockResolvedValue({ tenantId: TENANT_ID, readiness: {}, assignments: { primaryOwners: [], currentPrimaryOwnerAssignmentId: null, billingContacts: [], securityContacts: [] }, eligibleCandidates: { primaryOwner: [], billingContact: [], securityContact: [] } });
    lifecycleNotificationRecipientManagement.assignRecipient.mockResolvedValue({ status: 'ASSIGNED', tenantId: TENANT_ID, assignmentId: '550e8400-e29b-41d4-a716-446655440099', role: 'BILLING_CONTACT', funcionarioId: '550e8400-e29b-41d4-a716-446655440098', readiness: 'CONFIGURED_VALID' });
    lifecycleNotificationRecipientManagement.revokeRecipient.mockResolvedValue({ status: 'REVOKED', tenantId: TENANT_ID, assignmentId: '550e8400-e29b-41d4-a716-446655440099', role: 'PRIMARY_OWNER', funcionarioId: '550e8400-e29b-41d4-a716-446655440098', readiness: 'CONFIGURED_VALID' });

    const moduleRef = await Test.createTestingModule({
      controllers: [SuperAdminEntitlementController],
      providers: [
        SuperAdminGuard,
        { provide: TenantEntitlementObservabilityService, useValue: observabilityService },
        { provide: TrialEndDateCleanupService, useValue: cleanupService },
        { provide: DemoTrialStatusRepairService, useValue: demoRepairService },
        { provide: TrialExpirationTransitionService, useValue: trialExpirationTransitionService },
        { provide: TenantLifecycleNotificationObservabilityService, useValue: lifecycleNotificationObservability },
        { provide: TenantLifecycleNotificationOutboxService, useValue: lifecycleNotificationOutbox },
        { provide: TenantLifecycleNotificationRecipientObservabilityService, useValue: lifecycleNotificationRecipients },
        { provide: TenantLifecycleNotificationRecipientManagementService, useValue: lifecycleNotificationRecipientManagement },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useClass(FakeJwtAuthGuard)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('declara JwtAuthGuard, SuperAdminGuard e SkipTenantGuard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, SuperAdminEntitlementController) ?? [];
    const skipTenant = Reflect.getMetadata(SKIP_TENANT_GUARD, SuperAdminEntitlementController);

    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(SuperAdminGuard);
    expect(skipTenant).toBe(true);
  });

  it('sem JWT retorna 401', async () => {
    await request(app.getHttpServer())
      .get('/super-admin/entitlements/summary')
      .expect(401);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/lifecycle-notifications/outbox')
      .expect(401);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/lifecycle-notifications/recipients/preview')
      .expect(401);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/lifecycle-notifications/recipients/management-state')
      .expect(401);
  });

  it('ADMIN e GERENTE retornam 403', async () => {
    await request(app.getHttpServer())
      .get('/super-admin/entitlements/summary')
      .set('Authorization', 'Bearer admin')
      .expect(403);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/summary')
      .set('Authorization', 'Bearer gerente')
      .expect(403);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/lifecycle-notifications/outbox')
      .set('Authorization', 'Bearer admin')
      .expect(403);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/lifecycle-notifications/recipients/preview')
      .set('Authorization', 'Bearer gerente')
      .expect(403);

    await request(app.getHttpServer())
      .get(`/super-admin/entitlements/lifecycle-notifications/recipients/management-state?tenantId=${TENANT_ID}`)
      .set('Authorization', 'Bearer admin')
      .expect(403);
  });

  it('permite preview read-only da outbox para SUPER_ADMIN', async () => {
    await request(app.getHttpServer())
      .get(`/super-admin/entitlements/lifecycle-notifications/outbox?tenantId=${TENANT_ID}&status=PENDING_OBSERVE`)
      .set('Authorization', 'Bearer super')
      .expect(200)
      .expect((res) => expect(res.body.items).toEqual([]));

    expect(lifecycleNotificationOutbox.preview).toHaveBeenCalledWith({ tenantId: TENANT_ID, status: 'PENDING_OBSERVE' });
  });

  it('permite preview read-only de destinatários para SUPER_ADMIN sem PII', async () => {
    await request(app.getHttpServer())
      .get(`/super-admin/entitlements/lifecycle-notifications/recipients/preview?tenantId=${TENANT_ID}&policy=PRIMARY_OWNER&resolved=false`)
      .set('Authorization', 'Bearer super')
      .expect(200)
      .expect((res) => expect(JSON.stringify(res.body)).not.toMatch(/email|nome|telefone/i));

    expect(lifecycleNotificationRecipients.preview).toHaveBeenCalledWith({ tenantId: TENANT_ID, policy: 'PRIMARY_OWNER', resolved: 'false' });
  });

  it('SUPER_ADMIN acessa resumo e lista', async () => {
    await request(app.getHttpServer())
      .get('/super-admin/entitlements/summary')
      .set('Authorization', 'Bearer super')
      .expect(200)
      .expect((res) => {
        expect(res.body.mode).toBe('observe');
        expect(res.body.summaryScope).toBe('PAGE');
      });

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/tenants?source=ACTIVE_SUBSCRIPTION&isDivergent=false&overrideType=DEMO_INTERNAL&trialStatus=ACTIVE')
      .set('Authorization', 'Bearer super')
      .expect(200)
      .expect((res) => {
        expect(res.body.items[0].tenantId).toBe(TENANT_ID);
        expect(res.body.items[0].shouldEnforce).toBe(false);
      });

    expect(observabilityService.listTenantDiagnostics).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'ACTIVE_SUBSCRIPTION',
        isDivergent: 'false',
        overrideType: LifecycleOverrideType.DEMO_INTERNAL,
        trialStatus: 'ACTIVE',
      }),
      expect.objectContaining({ id: 'super_admin-1' }),
    );
  });

  it('mantem contrato anterior e permite campos opcionais de lifecycle override', async () => {
    observabilityService.listTenantDiagnostics.mockResolvedValueOnce({
      mode: 'observe',
      summaryScope: 'PAGE',
      items: [
        diagnostic({
          source: TenantEntitlementSource.LIFECYCLE_OVERRIDE,
          reason: 'TENANT_LIFECYCLE_OVERRIDE',
          overrideType: LifecycleOverrideType.DEMO_INTERNAL,
          overrideReason: 'LIFECYCLE_OVERRIDE_DEMO_INTERNAL',
          matchedConditions: [LifecycleOverrideType.DEMO_INTERNAL],
          lifecycle: 'DEMO_INTERNAL',
          billingEnabled: false,
        }),
      ],
      page: 1,
      limit: 25,
      total: 1,
      totalAnalyzed: 1,
      filteredCount: 1,
    });

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/tenants?source=LIFECYCLE_OVERRIDE')
      .set('Authorization', 'Bearer super')
      .expect(200)
      .expect((res) => {
        expect(res.body.mode).toBe('observe');
        expect(res.body.items[0]).toMatchObject({
          source: TenantEntitlementSource.LIFECYCLE_OVERRIDE,
          overrideType: LifecycleOverrideType.DEMO_INTERNAL,
          shouldEnforce: false,
        });
      });
  });

  it('detalhe valida UUID e retorna 404 do service para tenant inexistente', async () => {
    await request(app.getHttpServer())
      .get('/super-admin/entitlements/tenants/not-a-uuid')
      .set('Authorization', 'Bearer super')
      .expect(400);

    observabilityService.getTenantDiagnostic.mockRejectedValueOnce(
      new NotFoundException({ code: 'TENANT_NOT_FOUND' }),
    );

    await request(app.getHttpServer())
      .get(`/super-admin/entitlements/tenants/${TENANT_ID}`)
      .set('Authorization', 'Bearer super')
      .expect(404);
  });

  it('retorna 400 quando trialStatus e invalido', async () => {
    observabilityService.listTenantDiagnostics.mockRejectedValueOnce(
      new BadRequestException({ code: 'INVALID_TRIAL_STATUS_FILTER' }),
    );

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/tenants?trialStatus=INVALID')
      .set('Authorization', 'Bearer super')
      .expect(400);
  });

  it('protege preview e execucao para SUPER_ADMIN', async () => {
    await request(app.getHttpServer())
      .get('/super-admin/entitlements/trial-end-date-cleanup/preview')
      .expect(401);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/trial-end-date-cleanup/preview')
      .set('Authorization', 'Bearer admin')
      .expect(403);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/trial-end-date-cleanup/preview')
      .set('Authorization', 'Bearer super')
      .expect(200)
      .expect({ mode: 'dry-run', candidateCount: 0, candidates: [] });

    await request(app.getHttpServer())
      .post('/super-admin/entitlements/trial-end-date-cleanup/execute')
      .set('Authorization', 'Bearer super')
      .send({ confirmation: TRIAL_END_DATE_CLEANUP_CONFIRMATION, expectedCandidateCount: 0 })
      .expect(201);

    expect(cleanupService.execute).toHaveBeenCalledWith(
      { confirmation: TRIAL_END_DATE_CLEANUP_CONFIRMATION, expectedCandidateCount: 0 },
      { id: 'super_admin-1' },
    );
  });

  it('protege o reparo historico de DEMO para SUPER_ADMIN', async () => {
    await request(app.getHttpServer())
      .get('/super-admin/entitlements/demo-trial-status-repair/preview')
      .set('Authorization', 'Bearer gerente')
      .expect(403);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/demo-trial-status-repair/preview')
      .set('Authorization', 'Bearer super')
      .expect(200);

    await request(app.getHttpServer())
      .post('/super-admin/entitlements/demo-trial-status-repair/execute')
      .set('Authorization', 'Bearer super')
      .send({ confirmation: DEMO_TRIAL_STATUS_REPAIR_CONFIRMATION, expectedCandidateCount: 2 })
      .expect(201);
  });

  it('protege preview e execute da transição de trial vencido', async () => {
    await request(app.getHttpServer())
      .get('/super-admin/entitlements/trial-expiration-transition/preview')
      .expect(401);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/trial-expiration-transition/preview')
      .set('Authorization', 'Bearer admin')
      .expect(403);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/trial-expiration-transition/preview')
      .set('Authorization', 'Bearer gerente')
      .expect(403);

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/trial-expiration-transition/preview')
      .set('Authorization', 'Bearer super')
      .expect(200);

    await request(app.getHttpServer())
      .post('/super-admin/entitlements/trial-expiration-transition/execute')
      .set('Authorization', 'Bearer super')
      .send({
        confirmation: TRIAL_EXPIRATION_TRANSITION_CONFIRMATION,
        expectedCandidateCount: 0,
      })
      .expect(201);

    expect(trialExpirationTransitionService.execute).toHaveBeenCalledWith(
      {
        confirmation: TRIAL_EXPIRATION_TRANSITION_CONFIRMATION,
        expectedCandidateCount: 0,
      },
      { id: 'super_admin-1' },
    );
  });

  it.each([
    {},
    { confirmation: 'wrong', expectedCandidateCount: 0 },
    { confirmation: TRIAL_EXPIRATION_TRANSITION_CONFIRMATION },
    { confirmation: TRIAL_EXPIRATION_TRANSITION_CONFIRMATION, expectedCandidateCount: -1 },
    { confirmation: TRIAL_EXPIRATION_TRANSITION_CONFIRMATION, expectedCandidateCount: 0.5 },
    { confirmation: TRIAL_EXPIRATION_TRANSITION_CONFIRMATION, expectedCandidateCount: 0, tenantId: TENANT_ID },
  ])('rejeita DTO inválido da transição de trial vencido', async (body) => {
    await request(app.getHttpServer())
      .post('/super-admin/entitlements/trial-expiration-transition/execute')
      .set('Authorization', 'Bearer super')
      .send(body)
      .expect(400);
  });

  it('permite management-state somente para SUPER_ADMIN, valida tenantId e não chama escrita', async () => {
    lifecycleNotificationRecipients.managementState.mockResolvedValueOnce({ tenantId: TENANT_ID, readiness: { primaryOwner: { readiness: 'CONFIGURED_INVALID', blockers: ['MULTIPLE_PRIMARY_OWNERS'] } }, assignments: { primaryOwners: [{ assignmentId: 'owner-a' }, { assignmentId: 'owner-b' }], currentPrimaryOwnerAssignmentId: null, billingContacts: [], securityContacts: [{ assignmentId: 'orphan', funcionarioId: 'missing', recipientState: 'MISSING_FUNCIONARIO', display: { name: null, cargo: null, status: null } }] }, eligibleCandidates: { primaryOwner: [], billingContact: [], securityContact: [] } });
    await request(app.getHttpServer())
      .get(`/super-admin/entitlements/lifecycle-notifications/recipients/management-state?tenantId=${TENANT_ID}`)
      .set('Authorization', 'Bearer super')
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({ tenantId: TENANT_ID, assignments: { currentPrimaryOwnerAssignmentId: null }, eligibleCandidates: expect.any(Object), readiness: expect.any(Object) });
        expect(res.body.assignments.primaryOwners).toHaveLength(2);
        expect(res.body.assignments.securityContacts[0]).toMatchObject({ assignmentId: 'orphan', recipientState: 'MISSING_FUNCIONARIO', display: { name: null, cargo: null, status: null } });
        expect(JSON.stringify(res.body)).not.toMatch(/cpf|telefone|senha|token|hash|payload|recipientReferenceHashes/i);
      });
    expect(lifecycleNotificationRecipients.managementState).toHaveBeenCalledWith(TENANT_ID);
    expect(lifecycleNotificationRecipientManagement.assignRecipient).not.toHaveBeenCalled();
    expect(lifecycleNotificationRecipientManagement.revokeRecipient).not.toHaveBeenCalled();
    expect(lifecycleNotificationRecipientManagement.transferPrimaryOwner).not.toHaveBeenCalled();

    await request(app.getHttpServer())
      .get('/super-admin/entitlements/lifecycle-notifications/recipients/management-state?tenantId=invalid')
      .set('Authorization', 'Bearer super')
      .expect(400);

    lifecycleNotificationRecipients.managementState.mockRejectedValueOnce(new NotFoundException({ code: 'TENANT_NOT_FOUND' }));
    await request(app.getHttpServer())
      .get(`/super-admin/entitlements/lifecycle-notifications/recipients/management-state?tenantId=${TENANT_ID}`)
      .set('Authorization', 'Bearer super')
      .expect(404);
  });

  it.each([
    '/super-admin/entitlements/lifecycle-notifications/recipients',
    '/super-admin/entitlements/lifecycle-notifications/recipients/revoke',
    '/super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer',
  ])('protege mutações de destinatários (%s)', async (path) => {
    await request(app.getHttpServer()).post(path).send({}).expect(401);
    await request(app.getHttpServer()).post(path).set('Authorization', 'Bearer admin').send({}).expect(403);
    await request(app.getHttpServer()).post(path).set('Authorization', 'Bearer gerente').send({}).expect(403);
  });

  it('aceita a atribuição por SUPER_ADMIN e não expõe PII', async () => {
    const body = { tenantId: TENANT_ID, funcionarioId: '550e8400-e29b-41d4-a716-446655440098', role: 'BILLING_CONTACT', idempotencyKey: 'assign-1' };
    await request(app.getHttpServer()).post('/super-admin/entitlements/lifecycle-notifications/recipients').set('Authorization', 'Bearer super').send(body).expect(201).expect((res) => {
      expect(res.body).toMatchObject({ status: 'ASSIGNED', tenantId: TENANT_ID, readiness: 'CONFIGURED_VALID' });
      expect(JSON.stringify(res.body)).not.toMatch(/email|nome|telefone/i);
    });
    expect(lifecycleNotificationRecipientManagement.assignRecipient).toHaveBeenCalledWith(body, expect.objectContaining({ id: 'super_admin-1' }));
  });

  it('aceita revogação de PRIMARY_OWNER no endpoint existente sem expor PII', async () => {
    const body = { tenantId: TENANT_ID, recipientAssignmentId: '550e8400-e29b-41d4-a716-446655440099', expectedRole: 'PRIMARY_OWNER', idempotencyKey: 'revoke-owner-1' };
    await request(app.getHttpServer()).post('/super-admin/entitlements/lifecycle-notifications/recipients/revoke').set('Authorization', 'Bearer super').send(body).expect(201).expect((res) => {
      expect(res.body).toMatchObject({ status: 'REVOKED', tenantId: TENANT_ID, role: 'PRIMARY_OWNER', readiness: 'CONFIGURED_VALID' });
      expect(JSON.stringify(res.body)).not.toMatch(/email|nome|telefone/i);
    });
    expect(lifecycleNotificationRecipientManagement.revokeRecipient).toHaveBeenCalledWith(body, expect.objectContaining({ id: 'super_admin-1' }));
  });

  it.each([
    {},
    { tenantId: 'invalid', funcionarioId: 'invalid', role: 'NOPE', idempotencyKey: 'x' },
    { tenantId: TENANT_ID, funcionarioId: '550e8400-e29b-41d4-a716-446655440098', role: 'PRIMARY_OWNER', idempotencyKey: 'x' },
    { tenantId: TENANT_ID, funcionarioId: '550e8400-e29b-41d4-a716-446655440098', role: 'BILLING_CONTACT', idempotencyKey: 'x', actor: 'forged' },
  ])('valida atribuição HTTP real', async (body) => {
    await request(app.getHttpServer()).post('/super-admin/entitlements/lifecycle-notifications/recipients').set('Authorization', 'Bearer super').send(body).expect(400);
  });

  it.each([
    {},
    { tenantId: 'invalid', newFuncionarioId: 'invalid', confirmation: 'wrong', idempotencyKey: 'x' },
    { tenantId: TENANT_ID, newFuncionarioId: '550e8400-e29b-41d4-a716-446655440098', confirmation: 'wrong', idempotencyKey: 'x' },
  ])('valida transferência HTTP real', async (body) => {
    await request(app.getHttpServer()).post('/super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer').set('Authorization', 'Bearer super').send(body).expect(400);
  });

  it.each([
    {},
    { tenantId: 'invalid', recipientAssignmentId: 'invalid', expectedRole: 'PRIMARY_OWNER', idempotencyKey: 'x' },
    { tenantId: TENANT_ID, recipientAssignmentId: '550e8400-e29b-41d4-a716-446655440099', expectedRole: 'NOPE', idempotencyKey: 'x' },
    { tenantId: TENANT_ID, recipientAssignmentId: '550e8400-e29b-41d4-a716-446655440099', expectedRole: 'PRIMARY_OWNER', idempotencyKey: '' },
  ])('valida revogação HTTP real', async (body) => {
    await request(app.getHttpServer()).post('/super-admin/entitlements/lifecycle-notifications/recipients/revoke').set('Authorization', 'Bearer super').send(body).expect(400);
  });
});
