import { GARCOM_ROUTE_ROLES, getGarcomDeniedRedirect } from './routeAccess';

describe('garcom route access', () => {
  it('permite apenas roles explicitamente autorizadas na superfície GARCOM', () => {
    expect(GARCOM_ROUTE_ROLES).toEqual(['GARCOM', 'ADMIN', 'GERENTE']);
  });

  it('redireciona COZINHEIRO com ambiente para o painel operacional do ambiente', () => {
    expect(getGarcomDeniedRedirect({ cargo: 'COZINHEIRO', role: 'COZINHEIRO', ambienteId: 'amb-1' })).toBe(
      '/dashboard/operacional/amb-1',
    );
  });

  it('redireciona aliases de preparo sem ambiente para a landing de cozinha', () => {
    expect(getGarcomDeniedRedirect({ cargo: 'COZINHA', role: 'COZINHA' })).toBe('/cozinha');
    expect(getGarcomDeniedRedirect({ cargo: 'BARTENDER', role: 'BARTENDER' })).toBe('/cozinha');
  });

  it('preserva landing das demais roles conhecidas', () => {
    expect(getGarcomDeniedRedirect({ cargo: 'ADMIN', role: 'ADMIN' })).toBe('/dashboard');
    expect(getGarcomDeniedRedirect({ cargo: 'GERENTE', role: 'GERENTE' })).toBe('/dashboard');
    expect(getGarcomDeniedRedirect({ cargo: 'CAIXA', role: 'CAIXA' })).toBe('/caixa');
    expect(getGarcomDeniedRedirect({ cargo: 'SUPER_ADMIN', role: 'SUPER_ADMIN' })).toBe('/super-admin');
  });
});
