import { Reflector } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { FeatureGuard, REQUIRE_FEATURE_KEY } from '../../common/tenant';
import { Feature } from '../../common/tenant/services/plan-features.service';
import { PedidoAnalyticsController } from './pedido-analytics.controller';

describe('PedidoAnalyticsController access policy', () => {
  const handler = PedidoAnalyticsController.prototype.getRelatorioGeral;
  const reflector = new Reflector();

  function canAccessAs(cargo: Cargo): boolean {
    const guard = new RolesGuard(reflector);
    const context = {
      getHandler: () => handler,
      getClass: () => PedidoAnalyticsController,
      switchToHttp: () => ({ getRequest: () => ({ user: { cargo } }) }),
    } as any;

    return guard.canActivate(context);
  }

  it('allows ADMIN and GERENTE and rejects operational roles', () => {
    expect(canAccessAs(Cargo.ADMIN)).toBe(true);
    expect(canAccessAs(Cargo.GERENTE)).toBe(true);
    expect(canAccessAs(Cargo.GARCOM)).toBe(false);
    expect(canAccessAs(Cargo.CAIXA)).toBe(false);
  });

  it('keeps the Analytics plan feature required at controller level', () => {
    expect(reflector.get<Feature[]>(REQUIRE_FEATURE_KEY, PedidoAnalyticsController)).toEqual([
      Feature.ANALYTICS,
    ]);
    expect(reflector.get<unknown[]>(ROLES_KEY, handler)).toEqual([Cargo.ADMIN, Cargo.GERENTE]);
  });

  it('keeps authentication, role and feature guards in the route guard chain', () => {
    const guards = reflector.get<unknown[]>(GUARDS_METADATA, PedidoAnalyticsController);
    expect(guards).toContain(FeatureGuard);
  });
});

