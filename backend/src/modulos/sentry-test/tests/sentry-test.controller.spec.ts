import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../../common/guards/super-admin.guard';
import { SentryTestController } from '../sentry-test.controller';

describe('SentryTestController', () => {
  const originalFlag = process.env.SENTRY_TEST_ENDPOINT_ENABLED;
  const superAdmin = { cargo: 'SUPER_ADMIN', id: 'sa-1', email: 'sa@example.com' };
  const tenantRoles = ['ADMIN', 'GERENTE', 'CAIXA', 'GARCOM'];

  afterEach(() => {
    process.env.SENTRY_TEST_ENDPOINT_ENABLED = originalFlag;
  });

  it('mantém defesa dupla com JwtAuthGuard e SuperAdminGuard no controller', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, SentryTestController) ?? [];

    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(SuperAdminGuard);
  });

  it('mantém checkAccess bloqueando roles de tenant antes de Sentry', () => {
    process.env.SENTRY_TEST_ENDPOINT_ENABLED = 'true';
    const sentryService = { isEnabled: true, captureJobException: jest.fn() };
    const controller = new SentryTestController(sentryService as any);

    for (const cargo of tenantRoles) {
      expect(() => controller.triggerTestError({ cargo })).toThrow(ForbiddenException);
    }
    expect(sentryService.captureJobException).not.toHaveBeenCalled();
  });

  it('mantém a flag SENTRY_TEST_ENDPOINT_ENABLED bloqueando SUPER_ADMIN quando desabilitada', () => {
    process.env.SENTRY_TEST_ENDPOINT_ENABLED = 'false';
    const sentryService = { isEnabled: true, captureJobException: jest.fn() };
    const controller = new SentryTestController(sentryService as any);

    expect(() => controller.triggerTestError(superAdmin)).toThrow(ForbiddenException);
    expect(sentryService.captureJobException).not.toHaveBeenCalled();
  });

  it('captura somente com SUPER_ADMIN e flag habilitada usando SentryService mockado', () => {
    process.env.SENTRY_TEST_ENDPOINT_ENABLED = 'true';
    const sentryService = { isEnabled: true, captureJobException: jest.fn() };
    const controller = new SentryTestController(sentryService as any);

    const result = controller.triggerTestError(superAdmin);

    expect(result).toEqual({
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
});
