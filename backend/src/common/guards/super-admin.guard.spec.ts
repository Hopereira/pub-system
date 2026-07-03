import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { SuperAdminGuard } from './super-admin.guard';

function makeContext(user?: any): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as ExecutionContext;
}

describe('SuperAdminGuard', () => {
  let guard: SuperAdminGuard;

  beforeEach(() => {
    guard = new SuperAdminGuard();
  });

  it('lança ForbiddenException sem request.user', () => {
    expect(() => guard.canActivate(makeContext())).toThrow(ForbiddenException);
  });

  it('lança ForbiddenException para ADMIN', () => {
    expect(() => guard.canActivate(makeContext({ cargo: 'ADMIN' }))).toThrow(ForbiddenException);
  });

  it('lança ForbiddenException para GERENTE', () => {
    expect(() => guard.canActivate(makeContext({ cargo: 'GERENTE' }))).toThrow(ForbiddenException);
  });

  it('não aceita apenas role=SUPER_ADMIN sem cargo, mantendo compatibilidade com checkSuperAdmin()', () => {
    expect(() => guard.canActivate(makeContext({ role: 'SUPER_ADMIN' }))).toThrow(ForbiddenException);
  });

  it('permite SUPER_ADMIN', () => {
    expect(guard.canActivate(makeContext({ cargo: 'SUPER_ADMIN' }))).toBe(true);
  });
});
