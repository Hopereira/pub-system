import { Test, TestingModule } from '@nestjs/testing';
import { CaixaService } from './caixa.service';
import { AberturaCaixaRepository } from './repositories/abertura-caixa.repository';
import { FechamentoCaixaRepository } from './repositories/fechamento-caixa.repository';
import { SangriaRepository } from './repositories/sangria.repository';
import { MovimentacaoCaixaRepository } from './repositories/movimentacao-caixa.repository';
import { TurnoRepository } from '../turno/turno.repository';
import { PedidosGateway } from '../pedido/pedidos.gateway';
import { ComandaRepository } from '../comanda/comanda.repository';
import { DataSource } from 'typeorm';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

describe('CaixaService', () => {
  let service: CaixaService;
  let aberturaCaixaRepository: any;
  let fechamentoCaixaRepository: any;
  let sangriaRepository: any;
  let movimentacaoCaixaRepository: any;
  const adminUser = { id: 'func-admin', cargo: 'ADMIN' };

  const mockAberturaCaixaRepository = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
  };

  const mockFechamentoCaixaRepository = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
  };

  const mockSangriaRepository = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
  };

  const mockMovimentacaoCaixaRepository = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
  };

  const mockTurnoRepository = {
    findOne: jest.fn(),
  };

  const mockPedidosGateway = {
    emitCaixaAtualizado: jest.fn(),
  };

  const mockComandaRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
  };

  const mockDataSource = {
    getRepository: jest.fn().mockReturnValue({
      createQueryBuilder: jest.fn().mockReturnValue({
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      }),
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CaixaService,
        {
          provide: AberturaCaixaRepository,
          useValue: mockAberturaCaixaRepository,
        },
        {
          provide: FechamentoCaixaRepository,
          useValue: mockFechamentoCaixaRepository,
        },
        {
          provide: SangriaRepository,
          useValue: mockSangriaRepository,
        },
        {
          provide: MovimentacaoCaixaRepository,
          useValue: mockMovimentacaoCaixaRepository,
        },
        {
          provide: TurnoRepository,
          useValue: mockTurnoRepository,
        },
        {
          provide: PedidosGateway,
          useValue: mockPedidosGateway,
        },
        {
          provide: ComandaRepository,
          useValue: mockComandaRepository,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    service = await module.resolve<CaixaService>(CaixaService);
    aberturaCaixaRepository = module.get(AberturaCaixaRepository);
    fechamentoCaixaRepository = module.get(FechamentoCaixaRepository);
    sangriaRepository = module.get(SangriaRepository);
    movimentacaoCaixaRepository = module.get(MovimentacaoCaixaRepository);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('deve estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('abrirCaixa', () => {
    const mockTurno = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      funcionarioId: 'func-uuid-1',
      ativo: true,
      checkOut: null,
      funcionario: { nome: 'João' },
    };

    it('deve abrir um caixa com valor inicial', async () => {
      const dto = {
        turnoFuncionarioId: mockTurno.id,
        valorInicial: 100,
        observacao: 'Abertura do turno da manhã',
      };

      const mockAbertura = {
        id: '123e4567-e89b-12d3-a456-426614174001',
        ...dto,
        status: 'ABERTO',
        dataAbertura: new Date(),
      };

      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockAberturaCaixaRepository.findOne.mockResolvedValue(null);
      mockAberturaCaixaRepository.create.mockReturnValue(mockAbertura);
      mockAberturaCaixaRepository.save.mockResolvedValue(mockAbertura);
      mockMovimentacaoCaixaRepository.create.mockReturnValue({});
      mockMovimentacaoCaixaRepository.save.mockResolvedValue({});

      const result = await service.abrirCaixa(dto);

      expect(result).toBeDefined();
      expect(result.valorInicial).toBe(100);
      expect(result.status).toBe('ABERTO');
    });

    it('deve lançar erro se turno não encontrado', async () => {
      const dto = {
        turnoFuncionarioId: 'turno-invalido',
        valorInicial: 100,
      };

      mockTurnoRepository.findOne.mockResolvedValue(null);

      await expect(service.abrirCaixa(dto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('deve lançar erro se já existe caixa aberto para o turno', async () => {
      const dto = {
        turnoFuncionarioId: mockTurno.id,
        valorInicial: 100,
      };

      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockAberturaCaixaRepository.findOne.mockResolvedValue({
        id: 'existing-id',
        status: 'ABERTO',
      });

      await expect(service.abrirCaixa(dto)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('fecharCaixa', () => {
    it('inclui fundo, suprimentos e sangrias no dinheiro sem misturar meios eletrônicos', async () => {
      const dto = {
        aberturaCaixaId: '123e4567-e89b-12d3-a456-426614174000',
        valorInformadoDinheiro: 365,
        valorInformadoPix: 85,
        valorInformadoDebito: 50,
        valorInformadoCredito: 10,
        valorInformadoValeRefeicao: 0,
        valorInformadoValeAlimentacao: 0,
      };

      const mockAbertura = {
        id: dto.aberturaCaixaId,
        tenantId: 'tenant-a',
        funcionarioId: 'operador-a',
        turnoFuncionarioId: null,
        valorInicial: 100,
        status: 'ABERTO',
      };

      const mockVendas = [
        { tipo: 'VENDA', formaPagamento: 'DINHEIRO', valor: 250 },
        { tipo: 'VENDA', formaPagamento: 'PIX', valor: 80 },
        { tipo: 'VENDA', formaPagamento: 'DEBITO', valor: 60 },
      ];
      const mockSuprimentos = [
        { tipo: 'SUPRIMENTO', formaPagamento: 'DINHEIRO', valor: 25 },
        { tipo: 'SUPRIMENTO', formaPagamento: 'DINHEIRO', valor: 15 },
      ];
      const mockSangrias = [{ valor: 20 }, { valor: 10 }];

      mockAberturaCaixaRepository.findOne.mockResolvedValue(mockAbertura);
      mockMovimentacaoCaixaRepository.find
        .mockResolvedValueOnce(mockVendas)
        .mockResolvedValueOnce(mockSuprimentos);
      mockSangriaRepository.find.mockResolvedValue(mockSangrias);
      mockFechamentoCaixaRepository.create.mockImplementation((data: any) => data);
      mockFechamentoCaixaRepository.save.mockImplementation(async (data: any) => data);
      mockAberturaCaixaRepository.save.mockResolvedValue({
        ...mockAbertura,
        status: 'FECHADO',
      });

      const result = await service.fecharCaixa(dto, adminUser);

      expect(result).toBeDefined();
      expect(result).toMatchObject({
        funcionarioId: 'operador-a',
        valorEsperadoDinheiro: 360,
        valorEsperadoPix: 80,
        valorEsperadoDebito: 60,
        valorEsperadoCredito: 0,
        valorEsperadoTotal: 390,
        valorInformadoTotal: 510,
        diferencaDinheiro: 5,
        diferencaPix: 5,
        diferencaDebito: -10,
        diferencaCredito: 10,
        diferencaTotal: 10,
        totalSangrias: 30,
        quantidadeSangrias: 2,
        quantidadeVendas: 3,
        ticketMedio: 130,
      });
      expect(mockMovimentacaoCaixaRepository.find).toHaveBeenNthCalledWith(1, {
        where: {
          aberturaCaixaId: dto.aberturaCaixaId,
          tipo: 'VENDA',
        },
      });
      expect(mockMovimentacaoCaixaRepository.find).toHaveBeenNthCalledWith(2, {
        where: {
          aberturaCaixaId: dto.aberturaCaixaId,
          tipo: 'SUPRIMENTO',
        },
      });
      expect(mockAberturaCaixaRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'FECHADO' }),
      );
    });

    it('deve fechar caixa de ADMIN/GERENTE sem turno (turnoFuncionarioId null)', async () => {
      const dto = {
        aberturaCaixaId: '123e4567-e89b-12d3-a456-426614174000',
        valorInformadoDinheiro: 266,
        valorInformadoPix: 0,
        valorInformadoDebito: 0,
        valorInformadoCredito: 0,
        valorInformadoValeRefeicao: 0,
        valorInformadoValeAlimentacao: 0,
      };

      // Abertura criada por ADMIN sem turno → turnoFuncionarioId null
      const mockAbertura = {
        id: dto.aberturaCaixaId,
        turnoFuncionarioId: null,
        funcionarioId: 'func-admin',
        status: 'ABERTO',
      };

      mockAberturaCaixaRepository.findOne.mockResolvedValue(mockAbertura);
      mockMovimentacaoCaixaRepository.find
        .mockResolvedValueOnce([{ formaPagamento: 'DINHEIRO', valor: 266 }])
        .mockResolvedValueOnce([]);
      mockSangriaRepository.find.mockResolvedValue([]);

      // O fechamento deve ser criado com turnoFuncionarioId null sem erro
      mockFechamentoCaixaRepository.create.mockImplementation((data: any) => data);
      mockFechamentoCaixaRepository.save.mockImplementation(async (e: any) => ({ id: 'fechamento-id', ...e }));
      mockAberturaCaixaRepository.save.mockResolvedValue({ ...mockAbertura, status: 'FECHADO' });

      const result = await service.fecharCaixa(dto, adminUser);

      expect(result).toBeDefined();
      expect(mockFechamentoCaixaRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ turnoFuncionarioId: null }),
      );
      expect(mockAberturaCaixaRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'FECHADO' }),
      );
    });

    it('deve lançar erro se caixa não encontrado', async () => {
      const dto = {
        aberturaCaixaId: 'invalid-id',
        valorInformadoDinheiro: 0,
        valorInformadoPix: 0,
        valorInformadoDebito: 0,
        valorInformadoCredito: 0,
        valorInformadoValeRefeicao: 0,
        valorInformadoValeAlimentacao: 0,
      };

      mockAberturaCaixaRepository.findOne.mockResolvedValue(null);

      await expect(service.fecharCaixa(dto, adminUser)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('deve lançar erro se caixa já está fechado', async () => {
      const dto = {
        aberturaCaixaId: '123e4567-e89b-12d3-a456-426614174000',
        valorInformadoDinheiro: 0,
        valorInformadoPix: 0,
        valorInformadoDebito: 0,
        valorInformadoCredito: 0,
        valorInformadoValeRefeicao: 0,
        valorInformadoValeAlimentacao: 0,
      };

      mockAberturaCaixaRepository.findOne.mockResolvedValue({
        id: dto.aberturaCaixaId,
        status: 'FECHADO',
      });

      await expect(service.fecharCaixa(dto, adminUser)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('impede que CAIXA feche abertura pertencente a outro operador do mesmo tenant', async () => {
      const dto = {
        aberturaCaixaId: '123e4567-e89b-12d3-a456-426614174000',
        valorInformadoDinheiro: 0,
        valorInformadoPix: 0,
        valorInformadoDebito: 0,
        valorInformadoCredito: 0,
        valorInformadoValeRefeicao: 0,
        valorInformadoValeAlimentacao: 0,
      };
      mockAberturaCaixaRepository.findOne.mockResolvedValue({
        id: dto.aberturaCaixaId,
        funcionarioId: 'caixa-owner',
        status: 'ABERTO',
      });

      await expect(
        service.fecharCaixa(dto, { id: 'different-cashier', cargo: 'CAIXA' }),
      ).rejects.toThrow(ForbiddenException);
      expect(mockFechamentoCaixaRepository.save).not.toHaveBeenCalled();
      expect(mockAberturaCaixaRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('registrarSangria', () => {
    it('deve registrar uma sangria corretamente', async () => {
      const dto = {
        aberturaCaixaId: '123e4567-e89b-12d3-a456-426614174000',
        valor: 500,
        motivo: 'Pagamento de fornecedor',
        autorizadoPor: 'João Silva - Gerente',
      };

      const mockAbertura = {
        id: dto.aberturaCaixaId,
        status: 'ABERTO',
      };

      const mockSangria = {
        id: 'sangria-id',
        ...dto,
        dataSangria: new Date(),
      };

      mockAberturaCaixaRepository.findOne.mockResolvedValue(mockAbertura);
      mockSangriaRepository.create.mockReturnValue(mockSangria);
      mockSangriaRepository.save.mockResolvedValue(mockSangria);
      mockMovimentacaoCaixaRepository.find.mockResolvedValue([]);
      mockSangriaRepository.find.mockResolvedValue([]);

      const result = await service.registrarSangria(dto);

      expect(result).toBeDefined();
      expect(result.valor).toBe(500);
      expect(result.motivo).toBe('Pagamento de fornecedor');
      expect(mockSangriaRepository.save).toHaveBeenCalled();
    });

    it('deve lançar erro se caixa não está aberto', async () => {
      const dto = {
        aberturaCaixaId: '123e4567-e89b-12d3-a456-426614174000',
        valor: 500,
        motivo: 'Pagamento de fornecedor',
      };

      mockAberturaCaixaRepository.findOne.mockResolvedValue({
        id: dto.aberturaCaixaId,
        status: 'FECHADO',
      });

      await expect(service.registrarSangria(dto)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('registrarVenda', () => {
    it('deve registrar uma venda e criar movimentação', async () => {
      const dto = {
        aberturaCaixaId: '123e4567-e89b-12d3-a456-426614174000',
        valor: 125.5,
        formaPagamento: 'PIX' as any,
        comandaId: '123e4567-e89b-12d3-a456-426614174001',
        comandaNumero: 'CMD-001',
      };

      const mockAbertura = {
        id: dto.aberturaCaixaId,
        status: 'ABERTO',
      };

      const mockMovimentacao = {
        id: 'movimentacao-id',
        ...dto,
        dataMovimentacao: new Date(),
      };

      mockAberturaCaixaRepository.findOne.mockResolvedValue(mockAbertura);
      mockMovimentacaoCaixaRepository.create.mockReturnValue(mockMovimentacao);
      mockMovimentacaoCaixaRepository.save.mockResolvedValue(mockMovimentacao);

      const result = await service.registrarVenda(dto);

      expect(result).toBeDefined();
      expect(result.valor).toBe(125.5);
      expect(result.formaPagamento).toBe('PIX');
      expect(mockMovimentacaoCaixaRepository.save).toHaveBeenCalled();
    });
  });

  describe('getCaixaAberto', () => {
    it('deve retornar caixa aberto por turno', async () => {
      const turnoId = '123e4567-e89b-12d3-a456-426614174000';

      const mockCaixa = {
        id: 'caixa-id',
        turnoFuncionarioId: turnoId,
        status: 'ABERTO',
        valorInicial: 100,
      };

      mockAberturaCaixaRepository.findOne.mockResolvedValue(mockCaixa);

      const result = await service.getCaixaAberto(turnoId);

      expect(result).toBeDefined();
      expect(result.turnoFuncionarioId).toBe(turnoId);
      expect(result.status).toBe('ABERTO');
    });

    it('deve retornar null se caixa não encontrado', async () => {
      const turnoId = 'invalid-id';

      mockAberturaCaixaRepository.findOne.mockResolvedValue(null);

      const result = await service.getCaixaAberto(turnoId);

      expect(result).toBeNull();
    });
  });

  describe('getResumoCaixa', () => {
    it('deve retornar resumo completo do caixa', async () => {
      const aberturaCaixaId = '123e4567-e89b-12d3-a456-426614174000';

      const mockAbertura = {
        id: aberturaCaixaId,
        valorInicial: 100,
        status: 'ABERTO',
      };

      const mockMovimentacoes = [
        { formaPagamento: 'DINHEIRO', valor: 50, tipo: 'VENDA' },
        { formaPagamento: 'PIX', valor: 100, tipo: 'VENDA' },
      ];

      const mockSangrias = [{ valor: 200, motivo: 'Teste' }];

      mockAberturaCaixaRepository.findOne.mockResolvedValue(mockAbertura);
      mockMovimentacaoCaixaRepository.find.mockResolvedValue(mockMovimentacoes);
      mockSangriaRepository.find.mockResolvedValue(mockSangrias);
      mockFechamentoCaixaRepository.findOne.mockResolvedValue(null);

      const result = await service.getResumoCaixa(aberturaCaixaId);

      expect(result).toBeDefined();
      expect(result.abertura).toBeDefined();
      expect(result.movimentacoes).toHaveLength(2);
      expect(result.sangrias).toHaveLength(1);
      expect(result.totalSangrias).toBe(200);
    });

    it('deve impedir CAIXA de acessar resumo de outro operador', async () => {
      const aberturaCaixaId = '123e4567-e89b-12d3-a456-426614174000';

      mockAberturaCaixaRepository.findOne.mockResolvedValue({
        id: aberturaCaixaId,
        funcionarioId: 'outro-caixa',
        status: 'ABERTO',
      });

      await expect(
        service.getResumoCaixa(aberturaCaixaId, { id: 'caixa-1', cargo: 'CAIXA' }),
      ).rejects.toThrow(ForbiddenException);

      expect(mockMovimentacaoCaixaRepository.find).not.toHaveBeenCalled();
      expect(mockSangriaRepository.find).not.toHaveBeenCalled();
    });

    it('deve permitir ADMIN acessar resumo de qualquer operador', async () => {
      const aberturaCaixaId = '123e4567-e89b-12d3-a456-426614174000';

      mockAberturaCaixaRepository.findOne.mockResolvedValue({
        id: aberturaCaixaId,
        funcionarioId: 'caixa-2',
        valorInicial: 100,
        status: 'ABERTO',
      });
      mockMovimentacaoCaixaRepository.find.mockResolvedValue([]);
      mockSangriaRepository.find.mockResolvedValue([]);
      mockFechamentoCaixaRepository.findOne.mockResolvedValue(null);

      const result = await service.getResumoCaixa(aberturaCaixaId, {
        id: 'admin-1',
        cargo: 'ADMIN',
      });

      expect(result).toBeDefined();
      expect(result.abertura.funcionarioId).toBe('caixa-2');
    });
  });

  // ============================================
  // TESTES H6: tenantId obrigatório em caixa
  // ============================================
  describe('tenantId obrigatório (H6)', () => {
    const mockTurno = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      funcionarioId: 'func-uuid-1',
      ativo: true,
      checkOut: null,
      funcionario: { nome: 'João' },
    };

    it('abrirCaixa — aberturaCaixaRepository.create é chamado via BaseTenantRepository (injeta tenantId)', async () => {
      const dto = { turnoFuncionarioId: mockTurno.id, valorInicial: 100 };
      const aberturaComTenant = {
        id: 'ab-uuid-1',
        ...dto,
        status: 'ABERTO',
        tenantId: 'tenant-uuid',
      };
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockAberturaCaixaRepository.findOne.mockResolvedValue(null);
      mockAberturaCaixaRepository.create.mockReturnValue(aberturaComTenant);
      mockAberturaCaixaRepository.save.mockResolvedValue(aberturaComTenant);
      mockMovimentacaoCaixaRepository.create.mockReturnValue({});
      mockMovimentacaoCaixaRepository.save.mockResolvedValue({});

      const result = await service.abrirCaixa(dto);

      expect(mockAberturaCaixaRepository.create).toHaveBeenCalled();
      expect(result).toBeDefined();
    });

    it('registrarSangria — sangriaRepository.create é chamado via BaseTenantRepository', async () => {
      const mockAbertura = {
        id: 'ab-uuid-1',
        status: 'ABERTO',
        tenantId: 'tenant-uuid',
        funcionarioId: 'func-uuid-1',
        turnoFuncionarioId: mockTurno.id,
        funcionario: { nome: 'João', cargo: 'CAIXA' },
      };
      const dto = {
        aberturaCaixaId: mockAbertura.id,
        valor: 50,
        motivo: 'Pagamento de fornecedor',
        turnoFuncionarioId: mockTurno.id,
        funcionarioId: 'func-uuid-1',
      };
      const sangriaComTenant = { id: 'sang-1', ...dto, tenantId: 'tenant-uuid' };

      mockAberturaCaixaRepository.findOne.mockResolvedValue(mockAbertura);
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockSangriaRepository.create.mockReturnValue(sangriaComTenant);
      mockSangriaRepository.save.mockResolvedValue(sangriaComTenant);
      mockMovimentacaoCaixaRepository.create.mockReturnValue({});
      mockMovimentacaoCaixaRepository.save.mockResolvedValue({});

      const result = await service.registrarSangria(dto);

      expect(mockSangriaRepository.create).toHaveBeenCalled();
      expect(result).toBeDefined();
    });

    it('movimentacaoCaixaRepository.create é chamado ao abrir caixa', async () => {
      const dto = { turnoFuncionarioId: mockTurno.id, valorInicial: 200 };
      const aberturaComTenant = {
        id: 'ab-uuid-2',
        ...dto,
        status: 'ABERTO',
        tenantId: 'tenant-uuid',
      };
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockAberturaCaixaRepository.findOne.mockResolvedValue(null);
      mockAberturaCaixaRepository.create.mockReturnValue(aberturaComTenant);
      mockAberturaCaixaRepository.save.mockResolvedValue(aberturaComTenant);
      mockMovimentacaoCaixaRepository.create.mockReturnValue({ tenantId: 'tenant-uuid' });
      mockMovimentacaoCaixaRepository.save.mockResolvedValue({ tenantId: 'tenant-uuid' });

      await service.abrirCaixa(dto);

      expect(mockMovimentacaoCaixaRepository.create).toHaveBeenCalled();
    });
  });

  // ============================================================
  // TESTES REGRESSÃO: normalização data string vs Date (T7)
  // Garante que MovimentacaoCaixa.data retornado como string
  // pelo driver PostgreSQL não causa TypeError em .toISOString()
  // ============================================================
  describe('getRelatorioFinanceiroCompleto — regressão data string/Date', () => {
    const mockTenantId = 'tenant-uuid-reg';

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('deve processar vendas com data como string (retorno PostgreSQL date)', async () => {
      const vendaComDataString = {
        id: 'mov-1',
        tenantId: mockTenantId,
        tipo: 'VENDA',
        valor: 50,
        formaPagamento: 'PIX',
        data: '2026-03-18' as any, // string, como retornado pelo driver
        hora: '10:30:00',
        comandaId: null,
        funcionarioId: 'func-1',
        aberturaCaixaId: 'ab-1',
        funcionario: null,
        aberturaCaixa: null,
      };

      mockMovimentacaoCaixaRepository.find.mockResolvedValue([vendaComDataString]);

      const result = await service.getRelatorioFinanceiroCompleto(mockTenantId, {
        periodo: 'personalizado',
        dataInicio: new Date('2026-03-18'),
        dataFim: new Date('2026-06-16'),
      });

      expect(result).toBeDefined();
      expect(result.financeiro.totalVendas).toBe(50);
      expect(result.financeiro.quantidadeVendas).toBe(1);
      // porDia não deve lançar TypeError
      expect(result.porDia).toBeInstanceOf(Array);
      expect(result.porDia[0].data).toBe('2026-03-18');
    });

    it('deve processar vendas com data como objeto Date real', async () => {
      const vendaComDateObj = {
        id: 'mov-2',
        tenantId: mockTenantId,
        tipo: 'VENDA',
        valor: 120,
        formaPagamento: 'DINHEIRO',
        data: new Date('2026-06-01') as any, // Date real
        hora: '14:00:00',
        comandaId: null,
        funcionarioId: 'func-1',
        aberturaCaixaId: 'ab-1',
        funcionario: null,
        aberturaCaixa: null,
      };

      mockMovimentacaoCaixaRepository.find.mockResolvedValue([vendaComDateObj]);

      const result = await service.getRelatorioFinanceiroCompleto(mockTenantId, {
        periodo: 'personalizado',
        dataInicio: new Date('2026-06-01'),
        dataFim: new Date('2026-06-01'),
      });

      expect(result.financeiro.totalVendas).toBe(120);
      expect(result.porDia[0].data).toBe('2026-06-01');
    });

    it('deve calcular ultimaVendaEm sem lançar erro quando data é string', async () => {
      const venda = {
        id: 'mov-3',
        tenantId: mockTenantId,
        tipo: 'VENDA',
        valor: 75,
        formaPagamento: 'CREDITO',
        data: '2026-05-20' as any, // string
        hora: '20:45:00',
        comandaId: null,
        funcionarioId: 'func-1',
        aberturaCaixaId: 'ab-1',
        funcionario: null,
        aberturaCaixa: null,
      };

      mockMovimentacaoCaixaRepository.find.mockResolvedValue([venda]);

      const result = await service.getRelatorioFinanceiroCompleto(mockTenantId, {
        periodo: 'personalizado',
        dataInicio: new Date('2026-05-01'),
        dataFim: new Date('2026-05-31'),
      });

      expect(result.financeiro.ultimaVendaEm).toBeTruthy();
      expect(typeof result.financeiro.ultimaVendaEm).toBe('string');
      // Deve ser um ISO string válido
      expect(() => new Date(result.financeiro.ultimaVendaEm!)).not.toThrow();
    });

    it('deve retornar ultimaVendaEm null quando não há vendas', async () => {
      mockMovimentacaoCaixaRepository.find.mockResolvedValue([]);

      const result = await service.getRelatorioFinanceiroCompleto(mockTenantId, {
        periodo: 'hoje',
      });

      expect(result.financeiro.ultimaVendaEm).toBeNull();
    });

    it('deve suportar periodo=90d com compararComPeriodoAnterior=true', async () => {
      const vendas = Array.from({ length: 5 }, (_, i) => ({
        id: `mov-90d-${i}`,
        tenantId: mockTenantId,
        tipo: 'VENDA',
        valor: 100 + i * 10,
        formaPagamento: 'PIX',
        data: `2026-04-${(i + 1).toString().padStart(2, '0')}` as any, // strings
        hora: '12:00:00',
        comandaId: null,
        funcionarioId: 'func-1',
        aberturaCaixaId: 'ab-1',
        funcionario: null,
        aberturaCaixa: null,
      }));

      // find é chamado 3x: período atual + período anterior + calcularTotalFinanceiro
      mockMovimentacaoCaixaRepository.find
        .mockResolvedValueOnce(vendas)      // busca principal
        .mockResolvedValueOnce(vendas)      // período anterior (calcularComparativoFinanceiro)
        .mockResolvedValueOnce(vendas);     // calcularTotalFinanceiro

      const result = await service.getRelatorioFinanceiroCompleto(mockTenantId, {
        periodo: '90d',
        agruparPor: 'dia',
        compararComPeriodoAnterior: true,
        limit: 100,
      });

      expect(result).toBeDefined();
      expect(result.comparativo).not.toBeNull();
      expect(result.comparativo).toHaveProperty('periodoAnteriorTotal');
      expect(result.comparativo).toHaveProperty('variacaoPercentual');
      // porDia não deve lançar TypeError com data como string
      expect(result.porDia).toBeInstanceOf(Array);
    });

    it('deve filtrar por formasPagamento usando In() sem lançar erro de query', async () => {
      const venda = {
        id: 'mov-fp',
        tenantId: mockTenantId,
        tipo: 'VENDA',
        valor: 200,
        formaPagamento: 'DEBITO',
        data: '2026-06-10' as any,
        hora: '09:00:00',
        comandaId: null,
        funcionarioId: 'func-1',
        aberturaCaixaId: 'ab-1',
        funcionario: null,
        aberturaCaixa: null,
      };

      mockMovimentacaoCaixaRepository.find.mockResolvedValue([venda]);

      const result = await service.getRelatorioFinanceiroCompleto(mockTenantId, {
        periodo: 'personalizado',
        dataInicio: new Date('2026-06-01'),
        dataFim: new Date('2026-06-30'),
        formasPagamento: ['DEBITO', 'CREDITO'],
      });

      expect(result.financeiro.totalVendas).toBe(200);
      // Verifica que o find foi chamado (o whereBase.formaPagamento usa In())
      expect(mockMovimentacaoCaixaRepository.find).toHaveBeenCalled();
    });
  });

  describe('auditoriaVendasDashboard - CRITICAL', () => {
    const mockTenantId = 'tenant-uuid-123';

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('deve retornar estrutura correta de auditoria V2', async () => {
      mockMovimentacaoCaixaRepository.find.mockResolvedValue([]);
      mockComandaRepository.find.mockResolvedValue([]);

      const result = await service.auditoriaVendasDashboard({
        periodo: 'hoje',
        tenantId: mockTenantId,
      });

      expect(result).toHaveProperty('periodo');
      expect(result).toHaveProperty('caixa');
      expect(result).toHaveProperty('operacional');
      expect(result).toHaveProperty('produtos');
      expect(result).toHaveProperty('divergencias');
      expect(result).toHaveProperty('diagnostico');
      expect(result).toHaveProperty('metadata');
      expect(result.metadata.tenantId).toBe(mockTenantId);
      expect(result.metadata.versao).toBe('2.0.0');
      expect(result.periodo).toHaveProperty('timezone');
    });

    it('reconhece dataFechamento persistida na auditoria sem inferir data histórica', async () => {
      const dataFechamento = new Date('2026-12-15T14:30:00.000Z');
      mockMovimentacaoCaixaRepository.find.mockResolvedValue([{
        id: 'movement-close-time',
        comandaId: 'comanda-close-time',
        valor: '50.00',
        formaPagamento: 'PIX',
        data: new Date(),
        hora: '14:30:00',
      }]);
      mockComandaRepository.find
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{
          id: 'comanda-close-time',
          status: 'FECHADA',
          dataAbertura: new Date('2026-12-15T14:00:00.000Z'),
          dataFechamento,
          pedidos: [],
        }]);

      const result = await service.auditoriaVendasDashboard({
        periodo: 'hoje',
        tenantId: mockTenantId,
      });

      expect(result.divergencias.comandasSemDataFechamentoPersistida).toEqual([]);
      expect(result.diagnostico).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ codigo: 'COMANDA_SEM_DATA_FECHAMENTO_PERSISTIDA' }),
      ]));
    });

    it('deve lançar erro se tenantId não for fornecido', async () => {
      await expect(service.auditoriaVendasDashboard({})).rejects.toThrow('TenantId é obrigatório');
    });
  });
});
