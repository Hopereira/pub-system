import { CanActivate, ExecutionContext, INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../auth/guards/roles.guard';
import { Cargo } from '../../../modulos/funcionario/enums/cargo.enum';
import { TenantContextService } from '../tenant-context.service';
import { TENANT_RECIPIENT_MANAGEMENT_SERVICE } from '../services/tenant-lifecycle-notification-recipient-management.constants';
import { TenantLifecycleNotificationRecipientObservabilityService } from '../services/tenant-lifecycle-notification-recipient-observability.service';
import { TenantLifecycleNotificationRecipientManagementController } from './tenant-lifecycle-notification-recipient-management.controller';

const TENANT_ID = '550e8400-e29b-41d4-a716-446655440001';
const FUNCIONARIO_ID = '550e8400-e29b-41d4-a716-446655440098';
const ASSIGNMENT_ID = '550e8400-e29b-41d4-a716-446655440099';

class FakeJwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const auth = req.headers.authorization;
    if (!auth) throw new UnauthorizedException('missing token');
    const cargo = ({ 'Bearer super': Cargo.SUPER_ADMIN, 'Bearer admin': Cargo.ADMIN, 'Bearer gerente': Cargo.GERENTE, 'Bearer caixa': Cargo.CAIXA, 'Bearer garcom': Cargo.GARCOM, 'Bearer cozinheiro': Cargo.COZINHEIRO, 'Bearer cozinha': Cargo.COZINHA, 'Bearer bartender': Cargo.BARTENDER } as Record<string, Cargo>)[auth];
    if (!cargo) throw new UnauthorizedException('invalid token');
    req.user = { id: `${cargo.toLowerCase()}-1`, sub: `${cargo.toLowerCase()}-1`, cargo, tenantId: TENANT_ID };
    return true;
  }
}

describe('TenantLifecycleNotificationRecipientManagementController', () => {
  let app: INestApplication;
  const tenantContext = { getTenantId: jest.fn(() => TENANT_ID) };
  const recipients = { managementState: jest.fn() };
  const management = { assignRecipient: jest.fn(), revokeRecipient: jest.fn(), transferPrimaryOwner: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    recipients.managementState.mockResolvedValue({ tenantId: TENANT_ID, readiness: {}, assignments: { primaryOwners: [], currentPrimaryOwnerAssignmentId: null, billingContacts: [], securityContacts: [] }, eligibleCandidates: { primaryOwner: [], billingContact: [], securityContact: [] } });
    management.assignRecipient.mockResolvedValue({ status: 'ASSIGNED', tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, role: 'BILLING_CONTACT', funcionarioId: FUNCIONARIO_ID, readiness: 'CONFIGURED_VALID' });
    management.revokeRecipient.mockResolvedValue({ status: 'REVOKED', tenantId: TENANT_ID, assignmentId: ASSIGNMENT_ID, role: 'PRIMARY_OWNER', funcionarioId: FUNCIONARIO_ID, readiness: 'CONFIGURED_VALID' });
    management.transferPrimaryOwner.mockResolvedValue({ status: 'TRANSFERRED', tenantId: TENANT_ID, previousOwnerAssignmentId: null, newOwnerAssignmentId: ASSIGNMENT_ID, readiness: 'CONFIGURED_VALID' });

    const moduleRef = await Test.createTestingModule({
      controllers: [TenantLifecycleNotificationRecipientManagementController],
      providers: [
        RolesGuard,
        { provide: TenantContextService, useValue: tenantContext },
        { provide: TenantLifecycleNotificationRecipientObservabilityService, useValue: recipients },
        { provide: TENANT_RECIPIENT_MANAGEMENT_SERVICE, useValue: management },
      ],
    }).overrideGuard(JwtAuthGuard).useClass(FakeJwtAuthGuard).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  afterEach(async () => { await app.close(); });

  it('permite management-state para ADMIN e GERENTE usando TenantContext', async () => {
    await request(app.getHttpServer()).get('/tenant/lifecycle-notifications/recipients/management-state').set('Authorization', 'Bearer admin').expect(200);
    await request(app.getHttpServer()).get('/tenant/lifecycle-notifications/recipients/management-state').set('Authorization', 'Bearer gerente').expect(200);
    expect(recipients.managementState).toHaveBeenCalledWith(TENANT_ID);
  });

  it.each(['caixa', 'garcom', 'cozinheiro', 'cozinha', 'bartender', 'super'])('bloqueia management-state para %s', async (token) => {
    await request(app.getHttpServer()).get('/tenant/lifecycle-notifications/recipients/management-state').set('Authorization', `Bearer ${token}`).expect(403);
  });

  it('retorna 401 sem JWT', async () => {
    await request(app.getHttpServer()).get('/tenant/lifecycle-notifications/recipients/management-state').expect(401);
  });

  it.each(['admin', 'gerente'])('permite %s criar, revogar e transferir sem tenantId do cliente', async (token) => {
    await request(app.getHttpServer()).post('/tenant/lifecycle-notifications/recipients').set('Authorization', `Bearer ${token}`).send({ funcionarioId: FUNCIONARIO_ID, role: 'BILLING_CONTACT', idempotencyKey: `${token}-assign-1` }).expect(201);
    await request(app.getHttpServer()).post('/tenant/lifecycle-notifications/recipients/revoke').set('Authorization', `Bearer ${token}`).send({ recipientAssignmentId: ASSIGNMENT_ID, expectedRole: 'PRIMARY_OWNER', idempotencyKey: `${token}-revoke-1` }).expect(201);
    await request(app.getHttpServer()).post('/tenant/lifecycle-notifications/recipients/primary-owner/transfer').set('Authorization', `Bearer ${token}`).send({ newFuncionarioId: FUNCIONARIO_ID, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: `${token}-transfer-1` }).expect(201);

    expect(management.assignRecipient).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT_ID, funcionarioId: FUNCIONARIO_ID }), expect.objectContaining({ actorType: 'TENANT_ADMIN', source: 'TENANT_RECIPIENT_MANAGEMENT' }));
    expect(management.revokeRecipient).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT_ID, recipientAssignmentId: ASSIGNMENT_ID }), expect.any(Object));
    expect(management.transferPrimaryOwner).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT_ID, newFuncionarioId: FUNCIONARIO_ID }), expect.any(Object));
  });

  it.each(['caixa', 'garcom', 'cozinheiro', 'cozinha', 'bartender', 'super'])('bloqueia mutacoes para %s', async (token) => {
    await request(app.getHttpServer()).post('/tenant/lifecycle-notifications/recipients').set('Authorization', `Bearer ${token}`).send({ funcionarioId: FUNCIONARIO_ID, role: 'BILLING_CONTACT', idempotencyKey: 'assign-1' }).expect(403);
    await request(app.getHttpServer()).post('/tenant/lifecycle-notifications/recipients/revoke').set('Authorization', `Bearer ${token}`).send({ recipientAssignmentId: ASSIGNMENT_ID, expectedRole: 'PRIMARY_OWNER', idempotencyKey: 'revoke-1' }).expect(403);
    await request(app.getHttpServer()).post('/tenant/lifecycle-notifications/recipients/primary-owner/transfer').set('Authorization', `Bearer ${token}`).send({ newFuncionarioId: FUNCIONARIO_ID, confirmation: 'TRANSFER_PRIMARY_OWNER', idempotencyKey: 'transfer-1' }).expect(403);
  });

  it('rejeita tenantId no body e na query', async () => {
    await request(app.getHttpServer()).post('/tenant/lifecycle-notifications/recipients').set('Authorization', 'Bearer admin').send({ tenantId: TENANT_ID, funcionarioId: FUNCIONARIO_ID, role: 'BILLING_CONTACT', idempotencyKey: 'assign-1' }).expect(400);
    await request(app.getHttpServer()).post(`/tenant/lifecycle-notifications/recipients?tenantId=${TENANT_ID}`).set('Authorization', 'Bearer admin').send({ funcionarioId: FUNCIONARIO_ID, role: 'BILLING_CONTACT', idempotencyKey: 'assign-1' }).expect(400);
    await request(app.getHttpServer()).get(`/tenant/lifecycle-notifications/recipients/management-state?tenantId=${TENANT_ID}`).set('Authorization', 'Bearer admin').expect(400);
  });
});
