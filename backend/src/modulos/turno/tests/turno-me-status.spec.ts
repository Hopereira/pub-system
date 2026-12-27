import { Test, TestingModule } from '@nestjs/testing';
import { TurnoService } from '../turno.service';
import { TurnoRepository } from '../turno.repository';
import { FuncionarioRepository } from '../../funcionario/funcionario.repository';
import { TurnoGateway } from '../turno.gateway';
import { OPERATIONAL_SESSION_DURATION_MS } from '../../../auth/helpers/employee-session.helper';

const mockFuncionarioRepo = {
  findOne: jest.fn(),
  save: jest.fn(),
  rawRepository: { findOne: jest.fn() },
};

const mockGateway = {
  emitCheckIn: jest.fn(),
  emitCheckOut: jest.fn(),
  emitFuncionariosAtualizados: jest.fn(),
};

const makeCheckIn = (hoursAgo: number): Date => {
  return new Date(Date.now() - hoursAgo * 60 * 60 * 1000);
};

const makeTurnoAtivo = (checkIn: Date) => ({
  id: 'turno-1',
  checkIn,
  funcionarioId: 'func-1',
  ativo: true,
  checkOut: null,
});

describe('TurnoService.getMeuStatus', () => {
  let service: TurnoService;
  let turnoRepo: any;

  beforeEach(async () => {
    turnoRepo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((turno) => turno),
      save: jest.fn(),
      update: jest.fn(),
      findTurnoAtivo: jest.fn(),
      findTurnosAtivos: jest.fn().mockResolvedValue([]),
      findTurnosFuncionario: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TurnoService,
        { provide: TurnoRepository, useValue: turnoRepo },
        { provide: FuncionarioRepository, useValue: mockFuncionarioRepo },
        { provide: TurnoGateway, useValue: mockGateway },
      ],
    }).compile();

    service = await module.resolve<TurnoService>(TurnoService);
    jest.clearAllMocks();
  });

  it('returns requiresCheckIn=false for ADMIN (non-operational)', async () => {
    const result = await service.getMeuStatus('admin-1', 'ADMIN');
    expect(result.hasActiveTurno).toBe(false);
    expect(result.requiresCheckIn).toBe(false);
    expect(result.reason).toBeNull();
    expect(turnoRepo.findOne).not.toHaveBeenCalled();
  });

  it('returns requiresCheckIn=false for GERENTE (non-operational)', async () => {
    const result = await service.getMeuStatus('gerente-1', 'GERENTE');
    expect(result.requiresCheckIn).toBe(false);
    expect(turnoRepo.findOne).not.toHaveBeenCalled();
  });

  it('returns requiresCheckIn=false for SUPER_ADMIN', async () => {
    const result = await service.getMeuStatus('sa-1', 'SUPER_ADMIN');
    expect(result.requiresCheckIn).toBe(false);
    expect(turnoRepo.findOne).not.toHaveBeenCalled();
  });

  it('returns hasActiveTurno=true for GARCOM with active turno (2h)', async () => {
    turnoRepo.findOne.mockResolvedValue(makeTurnoAtivo(makeCheckIn(2)));
    const result = await service.getMeuStatus('func-1', 'GARCOM');
    expect(result.hasActiveTurno).toBe(true);
    expect(result.requiresCheckIn).toBe(false);
    expect(result.reason).toBeNull();
    expect(result.turnoId).toBe('turno-1');
    expect(result.minutesRemaining).toBeGreaterThan(300);
    expect(result.expiresAt).not.toBeNull();
  });

  it('returns hasActiveTurno=true for CAIXA with active turno (2h)', async () => {
    turnoRepo.findOne.mockResolvedValue(makeTurnoAtivo(makeCheckIn(2)));
    const result = await service.getMeuStatus('func-2', 'CAIXA');
    expect(result.hasActiveTurno).toBe(true);
  });

  it('returns hasActiveTurno=true for COZINHEIRO with active turno (1h)', async () => {
    turnoRepo.findOne.mockResolvedValue(makeTurnoAtivo(makeCheckIn(1)));
    const result = await service.getMeuStatus('func-3', 'COZINHEIRO');
    expect(result.hasActiveTurno).toBe(true);
    expect(result.minutesRemaining).toBeGreaterThan(400);
  });

  it('returns requiresCheckIn=true for GARCOM with no active turno', async () => {
    turnoRepo.findOne.mockResolvedValue(null);
    const result = await service.getMeuStatus('func-1', 'GARCOM');
    expect(result.hasActiveTurno).toBe(false);
    expect(result.requiresCheckIn).toBe(true);
    expect(result.reason).toBe('NO_ACTIVE_TURNO');
    expect(result.message).toBeTruthy();
  });

  it('returns TURNO_EXPIRED for GARCOM with 9h old turno', async () => {
    turnoRepo.findOne.mockResolvedValue(makeTurnoAtivo(makeCheckIn(9)));
    const result = await service.getMeuStatus('func-1', 'GARCOM');
    expect(result.hasActiveTurno).toBe(false);
    expect(result.requiresCheckIn).toBe(true);
    expect(result.reason).toBe('TURNO_EXPIRED');
    expect(result.message).toContain('encerrado automaticamente');
    expect(result.minutesRemaining).toBe(0);
  });

  it('returns TURNO_EXPIRED for BARTENDER with exactly 8h1min turno', async () => {
    const checkIn = new Date(Date.now() - (OPERATIONAL_SESSION_DURATION_MS + 60_000));
    turnoRepo.findOne.mockResolvedValue(makeTurnoAtivo(checkIn));
    const result = await service.getMeuStatus('func-1', 'BARTENDER');
    expect(result.reason).toBe('TURNO_EXPIRED');
  });

  it('returns active turno just before expiry (7h59min)', async () => {
    const checkIn = new Date(Date.now() - (OPERATIONAL_SESSION_DURATION_MS - 60_000));
    turnoRepo.findOne.mockResolvedValue(makeTurnoAtivo(checkIn));
    const result = await service.getMeuStatus('func-1', 'GARCOM');
    expect(result.hasActiveTurno).toBe(true);
    expect(result.minutesRemaining).toBeGreaterThanOrEqual(0);
    expect(result.minutesRemaining).toBeLessThanOrEqual(2);
  });

  it('does not expose sensitive data (tenantId, email, nome)', async () => {
    turnoRepo.findOne.mockResolvedValue(makeTurnoAtivo(makeCheckIn(2)));
    const result = await service.getMeuStatus('func-1', 'GARCOM');
    const raw = JSON.stringify(result);
    expect(raw).not.toContain('email');
    expect(raw).not.toContain('nome');
    expect(raw).not.toContain('tenantId');
    expect(raw).not.toContain('senha');
  });

  it('response does not include funcionario relation (only sanitized fields)', async () => {
    turnoRepo.findOne.mockResolvedValue(makeTurnoAtivo(makeCheckIn(1)));
    const result = await service.getMeuStatus('func-1', 'GARCOM');
    expect((result as any).funcionario).toBeUndefined();
    expect(result.turnoId).toBe('turno-1');
  });

  describe('tenant-scoped gateway events', () => {
    const employee = {
      id: 'func-1',
      tenantId: 'tenant-a',
      nome: 'Garcom A',
      cargo: 'GARCOM',
    };

    it('passes the employee tenant to check-in and active-list events', async () => {
      mockFuncionarioRepo.rawRepository.findOne.mockResolvedValue(employee);
      mockFuncionarioRepo.findOne.mockResolvedValue(employee);
      mockFuncionarioRepo.save.mockResolvedValue(employee);
      turnoRepo.findOne.mockResolvedValue(null);
      turnoRepo.save.mockImplementation(async (turno) => ({ id: 'turno-1', ...turno }));

      await service.checkIn({ funcionarioId: employee.id } as any);

      expect(mockGateway.emitCheckIn).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: employee.tenantId,
          funcionario: expect.objectContaining({ id: employee.id }),
        }),
        employee.tenantId,
      );
      expect(mockGateway.emitFuncionariosAtualizados).toHaveBeenCalledWith(employee.tenantId);
    });

    it('passes the active turn employee tenant to check-out and active-list events', async () => {
      const activeTurno = {
        id: 'turno-1',
        funcionarioId: employee.id,
        checkIn: makeCheckIn(1),
        ativo: true,
        checkOut: null,
        funcionario: { ...employee },
      };
      turnoRepo.findOne.mockResolvedValue(activeTurno);
      turnoRepo.save.mockImplementation(async (turno) => turno);
      mockFuncionarioRepo.save.mockResolvedValue(employee);

      await service.checkOut({ funcionarioId: employee.id } as any);

      expect(mockGateway.emitCheckOut).toHaveBeenCalledWith(
        expect.objectContaining({ funcionario: expect.objectContaining({ id: employee.id }) }),
        employee.tenantId,
      );
      expect(mockGateway.emitFuncionariosAtualizados).toHaveBeenCalledWith(employee.tenantId);
    });
  });
});
