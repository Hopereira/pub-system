import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { EmployeeSessionGuard } from './employee-session.guard';
import { SESSION_EXPIRED_CODE } from '../helpers/employee-session.helper';

const makeTurnoRepo = (turno: any) => ({
  findOne: jest.fn().mockResolvedValue(turno),
});

const makeContext = (user: any): ExecutionContext =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as any);

describe('EmployeeSessionGuard', () => {
  const tenantId = 'tenant-uuid-1';
  const funcionarioId = 'func-uuid-1';

  it('passa se user é null (sem autenticação)', async () => {
    const guard = new EmployeeSessionGuard(makeTurnoRepo(null) as any);
    const result = await guard.canActivate(makeContext(null));
    expect(result).toBe(true);
  });

  it('passa para cargo ADMIN (gerencial)', async () => {
    const guard = new EmployeeSessionGuard(makeTurnoRepo(null) as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'ADMIN', tenantId });
    expect(await guard.canActivate(ctx)).toBe(true);
  });

  it('passa para cargo GERENTE (gerencial)', async () => {
    const guard = new EmployeeSessionGuard(makeTurnoRepo(null) as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'GERENTE', tenantId });
    expect(await guard.canActivate(ctx)).toBe(true);
  });

  it('passa para cargo SUPER_ADMIN', async () => {
    const guard = new EmployeeSessionGuard(makeTurnoRepo(null) as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'SUPER_ADMIN', tenantId: null });
    expect(await guard.canActivate(ctx)).toBe(true);
  });

  it('passa para GARCOM sem turno ativo (sem check-in)', async () => {
    const guard = new EmployeeSessionGuard(makeTurnoRepo(null) as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'GARCOM', tenantId });
    expect(await guard.canActivate(ctx)).toBe(true);
  });

  it('passa para GARCOM com turno ativo há 7h59min', async () => {
    const checkIn = new Date(Date.now() - (8 * 60 * 60 * 1000 - 60 * 1000));
    const repo = makeTurnoRepo({ id: 'turno-1', checkIn });
    const guard = new EmployeeSessionGuard(repo as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'GARCOM', tenantId });
    expect(await guard.canActivate(ctx)).toBe(true);
  });

  it('bloqueia GARCOM com turno ativo há 8h01min', async () => {
    const checkIn = new Date(Date.now() - (8 * 60 * 60 * 1000 + 60 * 1000));
    const repo = makeTurnoRepo({ id: 'turno-1', checkIn });
    const guard = new EmployeeSessionGuard(repo as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'GARCOM', tenantId });

    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('resposta 401 contém code SESSION_EXPIRED_OPERATIONAL', async () => {
    const checkIn = new Date(Date.now() - (8 * 60 * 60 * 1000 + 60 * 1000));
    const repo = makeTurnoRepo({ id: 'turno-1', checkIn });
    const guard = new EmployeeSessionGuard(repo as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'COZINHEIRO', tenantId });

    try {
      await guard.canActivate(ctx);
      fail('deveria ter lançado exceção');
    } catch (e: any) {
      expect(e).toBeInstanceOf(UnauthorizedException);
      expect(e.response?.code).toBe(SESSION_EXPIRED_CODE);
    }
  });

  it('bloqueia CAIXA com sessão expirada', async () => {
    const checkIn = new Date(Date.now() - 9 * 60 * 60 * 1000);
    const guard = new EmployeeSessionGuard(makeTurnoRepo({ id: 'turno-1', checkIn }) as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'CAIXA', tenantId });
    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('bloqueia BARTENDER com sessão expirada', async () => {
    const checkIn = new Date(Date.now() - 9 * 60 * 60 * 1000);
    const guard = new EmployeeSessionGuard(makeTurnoRepo({ id: 'turno-1', checkIn }) as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'BARTENDER', tenantId });
    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('passa para COZINHA (alias legado) com turno há 7h59min', async () => {
    const checkIn = new Date(Date.now() - (8 * 60 * 60 * 1000 - 60 * 1000));
    const guard = new EmployeeSessionGuard(makeTurnoRepo({ id: 'turno-1', checkIn }) as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'COZINHA', tenantId });
    expect(await guard.canActivate(ctx)).toBe(true);
  });
});
