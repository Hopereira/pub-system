import { Test, TestingModule } from '@nestjs/testing';
import { CaixaController } from './caixa.controller';
import { CaixaService } from './caixa.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { EmployeeSessionGuard } from '../../auth/guards/employee-session.guard';

const mockCaixaService = {
  getRelatorioFinanceiroCompleto: jest.fn().mockResolvedValue({ totais: {} }),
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
    it('deve chamar getRelatorioFinanceiroCompleto, não getResumoCaixa', async () => {
      const user = { tenantId: 'tenant-123' };
      const filtros: any = { periodo: 'hoje' };

      await controller.getAnalyticsResumo(filtros, user);

      expect(mockCaixaService.getRelatorioFinanceiroCompleto).toHaveBeenCalledTimes(1);
      expect(mockCaixaService.getRelatorioFinanceiroCompleto).toHaveBeenCalledWith(
        'tenant-123',
        expect.objectContaining({ periodo: 'hoje' }),
      );
      expect(mockCaixaService.getResumoCaixa).not.toHaveBeenCalled();
    });

    it('deve chamar getRelatorioFinanceiroCompleto com tenantId vazio se não houver user', async () => {
      const filtros: any = {};

      await controller.getAnalyticsResumo(filtros, undefined);

      expect(mockCaixaService.getRelatorioFinanceiroCompleto).toHaveBeenCalledWith(
        '',
        expect.any(Object),
      );
      expect(mockCaixaService.getResumoCaixa).not.toHaveBeenCalled();
    });
  });

  describe('getResumoCaixa - rota GET :aberturaCaixaId/resumo', () => {
    it('deve chamar getResumoCaixa com UUID real, não getRelatorioFinanceiroCompleto', async () => {
      const uuid = '048fd170-4fe8-4a3f-8a0a-b88bc71d8161';

      await controller.getResumoCaixa(uuid);

      expect(mockCaixaService.getResumoCaixa).toHaveBeenCalledWith(uuid);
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
});
