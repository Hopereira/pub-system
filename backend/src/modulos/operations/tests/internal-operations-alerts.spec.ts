import { Test, TestingModule } from '@nestjs/testing';
import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { InternalOperationsAlertsController } from '../internal-operations-alerts.controller';
import { InternalOperationsAlertsService } from '../internal-operations-alerts.service';
import { LoggerService } from '../../../common/logger/logger.service';
import { AuditService } from '../../audit/audit.service';
import { IncidentsService } from '../../incidents/incidents.service';
import { SuperAdminAlertService } from '../../support/super-admin-alert.service';

const mockLogger = { log: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn(), critical: jest.fn() };
const mockAuditService = { log: jest.fn().mockResolvedValue(null) };
const mockIncidentsService = { autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined) };
const mockAlertService = { alert: jest.fn().mockResolvedValue(undefined) };

const VALID_SECRET = 'test-secret-abc123';

async function buildModule(secret?: string): Promise<{ ctrl: InternalOperationsAlertsController; svc: InternalOperationsAlertsService }> {
  if (secret !== undefined) process.env.INTERNAL_ALERTS_SECRET = secret;
  else delete process.env.INTERNAL_ALERTS_SECRET;

  const module: TestingModule = await Test.createTestingModule({
    controllers: [InternalOperationsAlertsController],
    providers: [
      InternalOperationsAlertsService,
      { provide: LoggerService, useValue: mockLogger },
      { provide: AuditService, useValue: mockAuditService },
      { provide: IncidentsService, useValue: mockIncidentsService },
      { provide: SuperAdminAlertService, useValue: mockAlertService },
    ],
  }).compile();

  return {
    ctrl: module.get(InternalOperationsAlertsController),
    svc: module.get(InternalOperationsAlertsService),
  };
}

describe('InternalOperationsAlertsController — segurança', () => {
  beforeEach(() => jest.clearAllMocks());
  afterAll(() => delete process.env.INTERNAL_ALERTS_SECRET);

  it('lança 503 quando INTERNAL_ALERTS_SECRET não configurado', async () => {
    const { ctrl } = await buildModule(undefined);
    await expect(ctrl.deployEvent(undefined as any, { event: 'deploy_succeeded' }))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('lança 401 quando secret está errado', async () => {
    const { ctrl } = await buildModule(VALID_SECRET);
    await expect(ctrl.deployEvent('wrong-secret', { event: 'deploy_succeeded' }))
      .rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('lança 401 quando secret está ausente', async () => {
    const { ctrl } = await buildModule(VALID_SECRET);
    await expect(ctrl.deployEvent(undefined as any, { event: 'deploy_succeeded' }))
      .rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('retorna 202 com secret correto', async () => {
    const { ctrl } = await buildModule(VALID_SECRET);
    const result = await ctrl.deployEvent(VALID_SECRET, { event: 'deploy_succeeded' });
    expect(result).toEqual({ accepted: true });
  });
});

describe('InternalOperationsAlertsService — deploy_succeeded', () => {
  beforeEach(() => jest.clearAllMocks());

  it('cria audit log DEPLOY_EXECUTED', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalOperationsAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAuditService },
        { provide: IncidentsService, useValue: mockIncidentsService },
        { provide: SuperAdminAlertService, useValue: mockAlertService },
      ],
    }).compile();
    const svc = module.get(InternalOperationsAlertsService);

    await svc.handleDeployEvent({
      event: 'deploy_succeeded',
      commit: 'abc123',
      runId: '999',
      activeColorBefore: 'blue',
      activeColorAfter: 'green',
    });

    expect(mockAuditService.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'DEPLOY_EXECUTED' }));
    expect(mockIncidentsService.autoCreateOrUpdate).not.toHaveBeenCalled();
    expect(mockAlertService.alert).not.toHaveBeenCalled();
  });
});

describe('InternalOperationsAlertsService — deploy_failed', () => {
  beforeEach(() => jest.clearAllMocks());

  it('cria audit DEPLOY_FAILED + incidente + alerta', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalOperationsAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAuditService },
        { provide: IncidentsService, useValue: mockIncidentsService },
        { provide: SuperAdminAlertService, useValue: mockAlertService },
      ],
    }).compile();
    const svc = module.get(InternalOperationsAlertsService);

    await svc.handleDeployEvent({ event: 'deploy_failed', commit: 'xyz999', runId: '1234' });

    expect(mockAuditService.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'DEPLOY_FAILED' }));
    expect(mockIncidentsService.autoCreateOrUpdate).toHaveBeenCalledWith(expect.objectContaining({ severity: 'high' }));
    expect(mockAlertService.alert).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warning' }));
  });

  it('não lança exceção se AlertingService falhar', async () => {
    mockAlertService.alert.mockRejectedValueOnce(new Error('channel down'));
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalOperationsAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAuditService },
        { provide: IncidentsService, useValue: mockIncidentsService },
        { provide: SuperAdminAlertService, useValue: mockAlertService },
      ],
    }).compile();
    const svc = module.get(InternalOperationsAlertsService);

    await expect(svc.handleDeployEvent({ event: 'deploy_failed', commit: 'fail1' })).resolves.not.toThrow();
  });
});

describe('InternalOperationsAlertsService — rollback_executed', () => {
  beforeEach(() => jest.clearAllMocks());

  it('cria audit ROLLBACK_EXECUTED + incidente critical + alerta critical', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalOperationsAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAuditService },
        { provide: IncidentsService, useValue: mockIncidentsService },
        { provide: SuperAdminAlertService, useValue: mockAlertService },
      ],
    }).compile();
    const svc = module.get(InternalOperationsAlertsService);

    await svc.handleRollbackEvent({ event: 'rollback_executed', fromColor: 'green', toColor: 'blue', reason: 'smoke_failed' });

    expect(mockAuditService.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'ROLLBACK_EXECUTED', severity: 'critical' }));
    expect(mockIncidentsService.autoCreateOrUpdate).toHaveBeenCalledWith(expect.objectContaining({ severity: 'critical' }));
    expect(mockAlertService.alert).toHaveBeenCalledWith(expect.objectContaining({ severity: 'critical' }));
  });

  it('cria audit ROLLBACK_FAILED para rollback_failed', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalOperationsAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAuditService },
        { provide: IncidentsService, useValue: mockIncidentsService },
        { provide: SuperAdminAlertService, useValue: mockAlertService },
      ],
    }).compile();
    const svc = module.get(InternalOperationsAlertsService);

    await svc.handleRollbackEvent({ event: 'rollback_failed', fromColor: 'green', toColor: 'blue' });

    expect(mockAuditService.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'ROLLBACK_FAILED' }));
    expect(mockIncidentsService.autoCreateOrUpdate).toHaveBeenCalledWith(expect.objectContaining({ severity: 'critical' }));
  });
});

describe('InternalOperationsAlertsService — kill_switch_changed', () => {
  beforeEach(() => jest.clearAllMocks());

  it('cria audit KILL_SWITCH_CHANGED + alerta warning para flag não crítica', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalOperationsAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAuditService },
        { provide: IncidentsService, useValue: mockIncidentsService },
        { provide: SuperAdminAlertService, useValue: mockAlertService },
      ],
    }).compile();
    const svc = module.get(InternalOperationsAlertsService);

    await svc.handleKillSwitchEvent({ event: 'kill_switch_changed', flag: 'NEW_ORDER_FLOW_ENABLED', oldValue: 'true', newValue: 'false', action: 'disable' });

    expect(mockAuditService.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'KILL_SWITCH_CHANGED' }));
    expect(mockAlertService.alert).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warning' }));
  });

  it('cria incidente para flag crítica desativada', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalOperationsAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAuditService },
        { provide: IncidentsService, useValue: mockIncidentsService },
        { provide: SuperAdminAlertService, useValue: mockAlertService },
      ],
    }).compile();
    const svc = module.get(InternalOperationsAlertsService);

    await svc.handleKillSwitchEvent({ event: 'kill_switch_changed', flag: 'TRIAL_LIFECYCLE_ENABLED', oldValue: 'true', newValue: 'false', action: 'disable' });

    expect(mockIncidentsService.autoCreateOrUpdate).toHaveBeenCalled();
    expect(mockAlertService.alert).toHaveBeenCalledWith(expect.objectContaining({ severity: 'critical' }));
  });
});

describe('InternalOperationsAlertsService — smoke', () => {
  beforeEach(() => jest.clearAllMocks());

  it('smoke_failed cria audit + incidente + alerta', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalOperationsAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAuditService },
        { provide: IncidentsService, useValue: mockIncidentsService },
        { provide: SuperAdminAlertService, useValue: mockAlertService },
      ],
    }).compile();
    const svc = module.get(InternalOperationsAlertsService);

    await svc.handleSmokeEvent({ event: 'smoke_failed', target: 'domain', activeColor: 'green' });

    expect(mockAuditService.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'SMOKE_FAILED' }));
    expect(mockIncidentsService.autoCreateOrUpdate).toHaveBeenCalled();
    expect(mockAlertService.alert).toHaveBeenCalledWith(expect.objectContaining({ severity: 'critical' }));
  });

  it('smoke_passed cria apenas audit SMOKE_PASSED, sem alerta externo', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalOperationsAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAuditService },
        { provide: IncidentsService, useValue: mockIncidentsService },
        { provide: SuperAdminAlertService, useValue: mockAlertService },
      ],
    }).compile();
    const svc = module.get(InternalOperationsAlertsService);

    await svc.handleSmokeEvent({ event: 'smoke_passed', target: 'domain', activeColor: 'green' });

    expect(mockAuditService.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'SMOKE_PASSED' }));
    expect(mockIncidentsService.autoCreateOrUpdate).not.toHaveBeenCalled();
    expect(mockAlertService.alert).not.toHaveBeenCalled();
  });

  it('não lança exceção se todos os serviços falharem', async () => {
    mockAuditService.log.mockRejectedValueOnce(new Error('DB down'));
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalOperationsAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAuditService },
        { provide: IncidentsService, useValue: mockIncidentsService },
        { provide: SuperAdminAlertService, useValue: mockAlertService },
      ],
    }).compile();
    const svc = module.get(InternalOperationsAlertsService);

    await expect(svc.handleSmokeEvent({ event: 'smoke_failed', target: 'domain' })).resolves.not.toThrow();
  });
});

describe('InternalOperationsAlertsController — rollback + kill-switch + smoke endpoints', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.INTERNAL_ALERTS_SECRET = VALID_SECRET;
  });
  afterAll(() => delete process.env.INTERNAL_ALERTS_SECRET);

  it('rollback-event aceita payload válido', async () => {
    const { ctrl } = await buildModule(VALID_SECRET);
    const result = await ctrl.rollbackEvent(VALID_SECRET, { event: 'rollback_executed', fromColor: 'green', toColor: 'blue' });
    expect(result).toEqual({ accepted: true });
  });

  it('kill-switch-event aceita payload válido', async () => {
    const { ctrl } = await buildModule(VALID_SECRET);
    const result = await ctrl.killSwitchEvent(VALID_SECRET, { event: 'kill_switch_changed', flag: 'NEW_ORDER_FLOW_ENABLED' });
    expect(result).toEqual({ accepted: true });
  });

  it('smoke-event aceita payload válido', async () => {
    const { ctrl } = await buildModule(VALID_SECRET);
    const result = await ctrl.smokeEvent(VALID_SECRET, { event: 'smoke_passed', target: 'domain' });
    expect(result).toEqual({ accepted: true });
  });
});
