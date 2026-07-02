import 'reflect-metadata';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { ForbiddenException } from '@nestjs/common';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { REQUIRE_FEATURE_KEY, Feature } from '../../common/tenant';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { AnalyticsController } from './analytics.controller';

describe('AnalyticsController', () => {
  const analyticsService = {
    getPerformanceGarcons: jest.fn(),
    getPerformanceAmbientes: jest.fn(),
    getProdutosMaisVendidos: jest.fn(),
    getRankingGarcons: jest.fn(),
    getEstatisticasGarcom: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /analytics/garcons/:id/estatisticas usa id do path param', async () => {
    analyticsService.getEstatisticasGarcom.mockResolvedValue({ totalEntregas: 1 });
    const controller = new AnalyticsController(analyticsService as any);

    await controller.getEstatisticasGarcom('garcom-123', 'semana', {
      user: { id: 'garcom-123', cargo: Cargo.GARCOM },
    });

    expect(analyticsService.getEstatisticasGarcom).toHaveBeenCalledWith('garcom-123', {
      periodo: 'semana',
    });

    const metadata = Reflect.getMetadata(
      ROUTE_ARGS_METADATA,
      AnalyticsController,
      'getEstatisticasGarcom',
    );
    const params = Object.values(metadata) as Array<{ index: number; data?: string }>;
    const hasPathParamId = Object.entries(metadata).some(([key, value]) => {
      const param = value as { index: number; data?: string };
      return key.startsWith(`${RouteParamtypes.PARAM}:`) && param.index === 0 && param.data === 'id';
    });
    const hasQueryId = Object.entries(metadata).some(([key, value]) => {
      const param = value as { index: number; data?: string };
      return key.startsWith(`${RouteParamtypes.QUERY}:`) && param.data === 'id';
    });

    expect(params).toEqual(expect.arrayContaining([expect.objectContaining({ index: 0, data: 'id' })]));
    expect(hasPathParamId).toBe(true);
    expect(hasQueryId).toBe(false);
  });

  it('GET /analytics/garcons/ranking não permite GARCOM no ranking geral', () => {
    const roles = Reflect.getMetadata(ROLES_KEY, AnalyticsController.prototype.getRankingGarcons);
    expect(roles).toEqual(expect.arrayContaining([Cargo.ADMIN, Cargo.GERENTE]));
    expect(roles).not.toContain(Cargo.GARCOM);
  });

  it('ADMIN pode consultar estatísticas de qualquer garçom e GARCOM só as próprias', async () => {
    analyticsService.getEstatisticasGarcom.mockResolvedValue({ totalEntregas: 1 });
    const controller = new AnalyticsController(analyticsService as any);

    await controller.getEstatisticasGarcom('garcom-123', 'hoje', {
      user: { id: 'admin-1', cargo: Cargo.ADMIN },
    });

    expect(analyticsService.getEstatisticasGarcom).toHaveBeenCalledWith('garcom-123', {
      periodo: 'hoje',
    });

    await expect(
      controller.getEstatisticasGarcom('garcom-999', 'hoje', {
        user: { id: 'garcom-123', cargo: Cargo.GARCOM },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('controller continua exigindo Feature.ANALYTICS', () => {
    expect(Reflect.getMetadata(REQUIRE_FEATURE_KEY, AnalyticsController)).toEqual([
      Feature.ANALYTICS,
    ]);
  });
});
