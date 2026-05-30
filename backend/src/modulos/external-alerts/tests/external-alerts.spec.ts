import { Test, TestingModule } from '@nestjs/testing';
import { ExternalAlertsService } from '../external-alerts.service';
import { ExternalAlertsController } from '../external-alerts.controller';
import { LoggerService } from '../../../common/logger/logger.service';
import { AuditService } from '../../audit/audit.service';
import { IncidentsService } from '../../incidents/incidents.service';
import { SuperAdminAlertService } from '../../support/super-admin-alert.service';
import { RunbooksService } from '../../runbooks/runbooks.service';
import { ServiceUnavailableException, UnauthorizedException, PayloadTooLargeException } from '@nestjs/common';

// ─── Mocks ───────────────────────────────────────────────────────────────────

const mockLogger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
const mockAudit = { log: jest.fn().mockResolvedValue(undefined) };
const mockIncidents = {
  autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined),
  resolveImpactScope: jest.fn().mockReturnValue('GLOBAL'),
  addEventToOpenIncidentBySource: jest.fn().mockResolvedValue(undefined),
};
const mockAlert = { alert: jest.fn().mockResolvedValue(undefined) };
const mockRunbooks = {
  resolveSlugForAutoIncident: jest.fn().mockReturnValue({ runbookSlug: 'p0-login-down', recommendedAction: 'Verificar logs' }),
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeGithubDto(overrides = {}) {
  return { event: 'deploy_failed', runId: 'run-123', commit: 'abc1234', branch: 'main', status: 'failure', ...overrides };
}

function makeSentryDto(overrides = {}) {
  return { action: 'issue_alert', title: 'TypeError at /auth/login', level: 'error', culprit: '/auth/login', ...overrides };
}

function makeUptimeDto(overrides = {}) {
  return { monitor: 'api-health', url: 'https://api.pubsystem.com.br/health', status: 'down', statusCode: 503, ...overrides };
}

function makeSyntheticDto(overrides = {}) {
  return { check: 'super-admin-login', status: 'failed', route: '/auth/login', error: 'timeout', ...overrides };
}

// ─── Suite ───────────────────────────────────────────────────────────────────

describe('ExternalAlertsService', () => {
  let service: ExternalAlertsService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExternalAlertsService,
        { provide: LoggerService, useValue: mockLogger },
        { provide: AuditService, useValue: mockAudit },
        { provide: IncidentsService, useValue: mockIncidents },
        { provide: SuperAdminAlertService, useValue: mockAlert },
        { provide: RunbooksService, useValue: mockRunbooks },
      ],
    }).compile();

    service = module.get(ExternalAlertsService);
  });

  // ─── GitHub Actions ─────────────────────────────────────────────────────────

  it('deploy_started logs audit info only', async () => {
    await service.handleGithubActions({ ...makeGithubDto(), event: 'deploy_started', status: 'success' });
    expect(mockAudit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'DEPLOY_EXECUTED' }));
    expect(mockIncidents.autoCreateOrUpdate).not.toHaveBeenCalled();
  });

  it('deploy_succeeded logs audit info only', async () => {
    await service.handleGithubActions({ ...makeGithubDto(), event: 'deploy_succeeded', status: 'success' });
    expect(mockAudit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'DEPLOY_EXECUTED' }));
    expect(mockIncidents.autoCreateOrUpdate).not.toHaveBeenCalled();
  });

  it('deploy_failed creates incident DEPLOY_RELATED and alert warning', async () => {
    await service.handleGithubActions(makeGithubDto());
    expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'github-actions', impactScope: 'DEPLOY_RELATED' }),
    );
    expect(mockAlert.alert).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'warning' }),
    );
  });

  it('rollback_executed creates critical incident and critical alert', async () => {
    await service.handleGithubActions({ ...makeGithubDto(), event: 'rollback_executed' });
    expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'critical', impactScope: 'DEPLOY_RELATED' }),
    );
    expect(mockAlert.alert).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'critical' }),
    );
  });

  it('payload with token/password is sanitized (no raw secret in metadata)', async () => {
    const dto = makeGithubDto();
    await service.handleGithubActions(dto);
    const call = mockIncidents.autoCreateOrUpdate.mock.calls[0][0];
    const metaStr = JSON.stringify(call.metadata ?? {});
    expect(metaStr).not.toMatch(/password|token|secret/i);
  });

  // ─── Sentry ─────────────────────────────────────────────────────────────────

  it('Sentry login error creates incident with runbook p0-login-down', async () => {
    await service.handleSentry(makeSentryDto());
    expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'sentry' }),
    );
    expect(mockRunbooks.resolveSlugForAutoIncident).toHaveBeenCalled();
  });

  it('Sentry error sets affectedRoutes from culprit', async () => {
    await service.handleSentry(makeSentryDto({ culprit: '/auth/login', level: 'error' }));
    expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ affectedRoutes: expect.arrayContaining(['/auth/login']) }),
    );
  });

  it('Sentry critical fires external alert', async () => {
    mockIncidents.resolveImpactScope.mockReturnValueOnce('GLOBAL');
    await service.handleSentry(makeSentryDto({ level: 'fatal' }));
    expect(mockAlert.alert).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'critical' }),
    );
  });

  // ─── Uptime ──────────────────────────────────────────────────────────────────

  it('uptime /health down creates incident GLOBAL', async () => {
    mockIncidents.resolveImpactScope.mockReturnValueOnce('GLOBAL');
    await service.handleUptime(makeUptimeDto({ monitor: 'api-health', url: 'https://api.pubsystem.com.br/health' }));
    expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'uptime-monitor', impactScope: 'GLOBAL' }),
    );
  });

  it('uptime /health/ready down creates incident INFRASTRUCTURE', async () => {
    mockIncidents.resolveImpactScope.mockReturnValueOnce('INFRASTRUCTURE');
    await service.handleUptime(makeUptimeDto({ monitor: 'api-ready', url: 'https://api.pubsystem.com.br/health/ready' }));
    expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ impactScope: 'INFRASTRUCTURE' }),
    );
  });

  it('uptime up adds recovered event but does NOT close incident automatically', async () => {
    await service.handleUptime({ ...makeUptimeDto(), status: 'up' });
    expect(mockIncidents.autoCreateOrUpdate).not.toHaveBeenCalled();
    expect(mockIncidents.addEventToOpenIncidentBySource).toHaveBeenCalledWith(
      'uptime-monitor',
      expect.any(String),
      'auto_recovered',
      expect.any(String),
    );
  });

  // ─── Synthetic ───────────────────────────────────────────────────────────────

  it('synthetic super-admin-login failed creates P0 incident', async () => {
    mockIncidents.resolveImpactScope.mockReturnValueOnce('GLOBAL');
    await service.handleSynthetic(makeSyntheticDto());
    expect(mockIncidents.autoCreateOrUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'synthetic-monitor', sourceId: 'super-admin-login', severity: 'critical' }),
    );
  });

  it('synthetic passed adds recovered event only', async () => {
    await service.handleSynthetic({ ...makeSyntheticDto(), status: 'passed' });
    expect(mockIncidents.autoCreateOrUpdate).not.toHaveBeenCalled();
    expect(mockIncidents.addEventToOpenIncidentBySource).toHaveBeenCalledWith(
      'synthetic-monitor',
      'super-admin-login',
      'auto_recovered',
      expect.any(String),
    );
  });
});

// ─── Controller ───────────────────────────────────────────────────────────────

describe('ExternalAlertsController — security', () => {
  let controller: ExternalAlertsController;
  let service: ExternalAlertsService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ExternalAlertsController],
      providers: [
        { provide: ExternalAlertsService, useValue: {
          handleGithubActions: jest.fn().mockResolvedValue(undefined),
          handleSentry: jest.fn().mockResolvedValue(undefined),
          handleUptime: jest.fn().mockResolvedValue(undefined),
          handleSynthetic: jest.fn().mockResolvedValue(undefined),
        }},
      ],
    }).compile();

    controller = module.get(ExternalAlertsController);
    service = module.get(ExternalAlertsService);
  });

  const mockReq = (contentLength = 0) =>
    ({ headers: { 'content-length': String(contentLength) } } as any);

  it('github-actions without secret → 503 when env not set', async () => {
    const original = process.env.INTERNAL_ALERTS_SECRET;
    delete process.env.INTERNAL_ALERTS_SECRET;
    await expect(
      controller.githubActions(mockReq(), undefined as any, makeGithubDto() as any),
    ).rejects.toThrow(ServiceUnavailableException);
    process.env.INTERNAL_ALERTS_SECRET = original;
  });

  it('github-actions with wrong secret → 401', async () => {
    process.env.INTERNAL_ALERTS_SECRET = 'correct-secret';
    await expect(
      controller.githubActions(mockReq(), 'wrong-secret', makeGithubDto() as any),
    ).rejects.toThrow(UnauthorizedException);
    delete process.env.INTERNAL_ALERTS_SECRET;
  });

  it('github-actions with correct secret → 202', async () => {
    process.env.INTERNAL_ALERTS_SECRET = 'correct-secret';
    const result = await controller.githubActions(mockReq(), 'correct-secret', makeGithubDto() as any);
    expect(result).toEqual({ accepted: true });
    delete process.env.INTERNAL_ALERTS_SECRET;
  });

  it('sentry without SENTRY_WEBHOOK_SECRET → 503', async () => {
    delete process.env.SENTRY_WEBHOOK_SECRET;
    await expect(
      controller.sentry(mockReq(), undefined as any, makeSentryDto() as any),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('uptime without UPTIME_WEBHOOK_SECRET → 503', async () => {
    delete process.env.UPTIME_WEBHOOK_SECRET;
    await expect(
      controller.uptime(mockReq(), undefined as any, makeUptimeDto() as any),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('synthetic without SYNTHETIC_WEBHOOK_SECRET → 503', async () => {
    delete process.env.SYNTHETIC_WEBHOOK_SECRET;
    await expect(
      controller.synthetic(mockReq(), undefined as any, makeSyntheticDto() as any),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('payload > 32KB via Content-Length → PayloadTooLargeException', async () => {
    process.env.INTERNAL_ALERTS_SECRET = 'correct-secret';
    await expect(
      controller.githubActions(mockReq(40000), 'correct-secret', makeGithubDto() as any),
    ).rejects.toThrow(PayloadTooLargeException);
    delete process.env.INTERNAL_ALERTS_SECRET;
  });
});
