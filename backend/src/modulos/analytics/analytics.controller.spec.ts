import 'reflect-metadata';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { REQUIRE_FEATURE_KEY, Feature } from '../../common/tenant';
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

    await controller.getEstatisticasGarcom('garcom-123', 'semana');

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

  it('controller continua exigindo Feature.ANALYTICS', () => {
    expect(Reflect.getMetadata(REQUIRE_FEATURE_KEY, AnalyticsController)).toEqual([
      Feature.ANALYTICS,
    ]);
  });
});
