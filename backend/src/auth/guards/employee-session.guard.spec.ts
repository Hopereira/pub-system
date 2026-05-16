import { ExecutionContext } from '@nestjs/common';
import { EmployeeSessionGuard } from './employee-session.guard';

const makeTurnoRepo = (turno: any) => ({
  findOne: jest.fn().mockResolvedValue(turno),
  update: jest.fn().mockResolvedValue(undefined),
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

  it('faz checkout automático e retorna true para GARCOM com turno há 8h01min', async () => {
    const checkIn = new Date(Date.now() - (8 * 60 * 60 * 1000 + 60 * 1000));
    const repo = makeTurnoRepo({ id: 'turno-1', checkIn });
    const guard = new EmployeeSessionGuard(repo as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'GARCOM', tenantId });

    const result = await guard.canActivate(ctx);
    expect(result).toBe(true);
    expect(repo.update).toHaveBeenCalledWith('turno-1', expect.objectContaining({
      ativo: false,
      checkOut: expect.any(Date),
      horasTrabalhadas: expect.any(Number),
    }));
  });

  it('faz checkout automático e retorna true para COZINHEIRO com turno expirado', async () => {
    const checkIn = new Date(Date.now() - (8 * 60 * 60 * 1000 + 60 * 1000));
    const repo = makeTurnoRepo({ id: 'turno-1', checkIn });
    const guard = new EmployeeSessionGuard(repo as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'COZINHEIRO', tenantId });

    const result = await guard.canActivate(ctx);
    expect(result).toBe(true);
    expect(repo.update).toHaveBeenCalled();
  });

  it('faz checkout automático para CAIXA com turno expirado', async () => {
    const checkIn = new Date(Date.now() - 9 * 60 * 60 * 1000);
    const repo = makeTurnoRepo({ id: 'turno-1', checkIn });
    const guard = new EmployeeSessionGuard(repo as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'CAIXA', tenantId });
    const result = await guard.canActivate(ctx);
    expect(result).toBe(true);
    expect(repo.update).toHaveBeenCalled();
  });

  it('faz checkout automático para BARTENDER com turno expirado', async () => {
    const checkIn = new Date(Date.now() - 9 * 60 * 60 * 1000);
    const repo = makeTurnoRepo({ id: 'turno-1', checkIn });
    const guard = new EmployeeSessionGuard(repo as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'BARTENDER', tenantId });
    const result = await guard.canActivate(ctx);
    expect(result).toBe(true);
    expect(repo.update).toHaveBeenCalled();
  });

  it('passa para COZINHA (alias legado) com turno há 7h59min', async () => {
    const checkIn = new Date(Date.now() - (8 * 60 * 60 * 1000 - 60 * 1000));
    const guard = new EmployeeSessionGuard(makeTurnoRepo({ id: 'turno-1', checkIn }) as any);
    const ctx = makeContext({ id: funcionarioId, cargo: 'COZINHA', tenantId });
    expect(await guard.canActivate(ctx)).toBe(true);
  });
});
