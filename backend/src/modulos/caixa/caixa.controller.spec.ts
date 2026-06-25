import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { CaixaController } from './caixa.controller';
import { CaixaService } from './caixa.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { EmployeeSessionGuard } from '../../auth/guards/employee-session.guard';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';

const mockRelatorioVazio = {
  periodo: { inicio: '2026-06-12T00:00:00.000Z', fim: '2026-06-12T23:59:59.000Z', timezone: 'America/Sao_Paulo' },
  financeiro: { totalVendas: 0, quantidadeVendas: 0, ticketMedio: 0, maiorVenda: 0, menorVenda: 0, ultimaVendaEm: null },
  porFormaPagamento: [],
  porDia: [],
  porHora: [],
  porSemana: [],
  porMes: [],
  porCaixa: [],
  porFuncionario: [],
  produtosMaisVendidos: [],
  comparativo: null,
  metadata: { tenantId: 'tenant-123', geradoEm: '', versao: '2.0.0', totalRegistros: 0, produtos: {} },
};

const mockCaixaService = {
  getRelatorioFinanceiroCompleto: jest.fn().mockResolvedValue(mockRelatorioVazio),
  getResumoCaixa: jest.fn().mockResolvedValue({ abertura: {} }),
  auditoriaVendasDashboard: jest.fn().mockResolvedValue({}),
  getCaixaAberto: jest.fn().mockResolvedValue(null),
  getCaixaAbertoPorFuncionario: jest.fn().mockResolvedValue(null),
  getCaixaAbertoAtual: jest.fn().mockResolvedValue(null),
  getTodosCaixasAbertos: jest.fn().mockResolvedValue([]),
  getHistoricoFechamentos: jest.fn().mockResolvedValue([]),
  getRelatorioVendasPorCaixa: jest.fn().mockResolvedValue({}),
  abrirCaixa: jest.fn().mockResolvedValue({}),
  fecharCaixa: jest.fn().mockResolvedValue({}),
  registrarSangria: jest.fn().mockResolvedValue({}),
  registrarVenda: jest.fn().mockResolvedValue({}),
  registrarSuprimento: jest.fn().mockResolvedValue({}),
};

const mockGuard = { canActivate: () => true };

describe('CaixaController', () => {
  let controller: CaixaController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CaixaController],
      providers: [{ provide: CaixaService, useValue: mockCaixaService }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(mockGuard)
      .overrideGuard(RolesGuard)
      .useValue(mockGuard)
      .overrideGuard(EmployeeSessionGuard)
      .useValue(mockGuard)
      .compile();

    controller = module.get<CaixaController>(CaixaController);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getAnalyticsResumo - rota GET analytics/resumo', () => {
    it('chamada mínima periodo=hoje&limit=5 não chama getResumoCaixa', async () => {
      const user = { tenantId: 'tenant-123' };
      const filtros: any = { periodo: 'hoje', limit: '5' };

      const result = await controller.getAnalyticsResumo(filtros, user);

      expect(mockCaixaService.getRelatorioFinanceiroCompleto).toHaveBeenCalledTimes(1);
      expect(mockCaixaService.getRelatorioFinanceiroCompleto).toHaveBeenCalledWith(
        'tenant-123',
        expect.objectContaining({ periodo: 'hoje', limit: 5 }),
      );
      expect(mockCaixaService.getResumoCaixa).not.toHaveBeenCalled();
      expect(result).toBeDefined();
    });

    it('chamada com agruparPor=dia e compararComPeriodoAnterior=true', async () => {
      const user = { tenantId: 'tenant-123' };
      const filtros: any = {
        periodo: 'hoje',
        dataInicio: '2026-06-12',
        dataFim: '2026-06-12',
        agruparPor: 'dia',
        compararComPeriodoAnterior: 'true',
        limit: '100',
      };

      await controller.getAnalyticsResumo(filtros, user);

      expect(mockCaixaService.getRelatorioFinanceiroCompleto).toHaveBeenCalledWith(
        'tenant-123',
        expect.objectContaining({
          periodo: 'hoje',
          agruparPor: 'dia',
          compararComPeriodoAnterior: true,
          limit: 100,
        }),
      );
    });

    it('compararComPeriodoAnterior=false quando string diferente de true', async () => {
      const user = { tenantId: 'tenant-123' };
      const filtros: any = { periodo: 'hoje', compararComPeriodoAnterior: 'false' };

      await controller.getAnalyticsResumo(filtros, user);

      expect(mockCaixaService.getRelatorioFinanceiroCompleto).toHaveBeenCalledWith(
        'tenant-123',
        expect.objectContaining({ compararComPeriodoAnterior: false }),
      );
    });

    it('sem vendas: deve retornar estrutura vazia sem 500', async () => {
      const user = { tenantId: 'tenant-sem-vendas' };
      const filtros: any = { periodo: 'hoje', limit: '5' };

      const result = await controller.getAnalyticsResumo(filtros, user);

      expect(result).toHaveProperty('financeiro');
      expect(result.financeiro.totalVendas).toBe(0);
      expect(result.porFormaPagamento).toEqual([]);
      expect(result.produtosMaisVendidos).toEqual([]);
    });

    it('com tenantId vazio quando user não fornecido', async () => {
      const filtros: any = {};

      await controller.getAnalyticsResumo(filtros, undefined);

      expect(mockCaixaService.getRelatorioFinanceiroCompleto).toHaveBeenCalledWith(
        '',
        expect.any(Object),
      );
      expect(mockCaixaService.getResumoCaixa).not.toHaveBeenCalled();
    });

    it('filtro valorMinimo/valorMaximo são convertidos para number', async () => {
      const user = { tenantId: 'tenant-123' };
      const filtros: any = { periodo: 'hoje', valorMinimo: '10.5', valorMaximo: '500' };

      await controller.getAnalyticsResumo(filtros, user);

      expect(mockCaixaService.getRelatorioFinanceiroCompleto).toHaveBeenCalledWith(
        'tenant-123',
        expect.objectContaining({ valorMinimo: 10.5, valorMaximo: 500 }),
      );
    });
  });

  describe('getResumoCaixa - rota GET :aberturaCaixaId/resumo', () => {
    it('deve chamar getResumoCaixa com UUID real, não getRelatorioFinanceiroCompleto', async () => {
      const uuid = '048fd170-4fe8-4a3f-8a0a-b88bc71d8161';

      await controller.getResumoCaixa(uuid);

      expect(mockCaixaService.getResumoCaixa).toHaveBeenCalledWith(uuid);
      expect(mockCaixaService.getRelatorioFinanceiroCompleto).not.toHaveBeenCalled();
    });

    it('string "analytics" não deve chamar getRelatorioFinanceiroCompleto via :id route', async () => {
      await controller.getResumoCaixa('analytics');

      expect(mockCaixaService.getResumoCaixa).toHaveBeenCalledWith('analytics');
      expect(mockCaixaService.getRelatorioFinanceiroCompleto).not.toHaveBeenCalled();
    });
  });

  describe('auditoriaVendasDashboard - rota GET auditoria/vendas-dashboard', () => {
    it('deve chamar auditoriaVendasDashboard, não getResumoCaixa', async () => {
      await controller.auditoriaVendasDashboard('hoje', undefined, undefined, undefined, undefined, undefined);

      expect(mockCaixaService.auditoriaVendasDashboard).toHaveBeenCalledTimes(1);
      expect(mockCaixaService.getResumoCaixa).not.toHaveBeenCalled();
    });
  });

  // ─── Roles: GET /caixa/aberto ────────────────────────────────────────────────
  describe('GET /caixa/aberto — @Roles (D6 corrigido)', () => {
    let rolesGuard: RolesGuard;
    let reflector: Reflector;

    const makeContext = (cargo: Cargo) => ({
      getHandler: () => CaixaController.prototype.getCaixaAberto,
      getClass: () => CaixaController,
      switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', cargo } }) }),
      getType: () => 'http',
      getArgs: () => [],
      getArgByIndex: () => undefined,
      switchToRpc: () => ({}),
      switchToWs: () => ({}),
    });

    beforeEach(async () => {
      const module = await Test.createTestingModule({
        controllers: [CaixaController],
        providers: [
          { provide: CaixaService, useValue: mockCaixaService },
          RolesGuard,
          Reflector,
        ],
      })
        .overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true })
        .overrideGuard(EmployeeSessionGuard).useValue({ canActivate: () => true })
        .compile();

      rolesGuard = module.get<RolesGuard>(RolesGuard);
      reflector = module.get<Reflector>(Reflector);
    });

    it('deve incluir GERENTE nas roles de getCaixaAberto', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, CaixaController.prototype.getCaixaAberto);
      expect(roles).toContain(Cargo.GERENTE);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN) as any)).toBe(true);
    });

    it('GERENTE → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE) as any)).toBe(true);
    });

    it('SUPER_ADMIN → canActivate true (bypass)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.SUPER_ADMIN) as any)).toBe(true);
    });

    it('CAIXA → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA) as any)).toBe(true);
    });

    it('GARCOM → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO) as any)).toBe(true);
    });

    it('BARTENDER → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER) as any)).toBe(true);
    });
  });
});
