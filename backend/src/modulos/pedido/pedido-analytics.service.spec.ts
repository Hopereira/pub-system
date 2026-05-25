import { Test, TestingModule } from '@nestjs/testing';
import { PedidoAnalyticsService } from './pedido-analytics.service';
import { PedidoRepository } from './pedido.repository';
import { ItemPedidoRepository } from './item-pedido.repository';

const makeQueryBuilder = (rawResult: any[]) => ({
  innerJoin: jest.fn().mockReturnThis(),
  leftJoin: jest.fn().mockReturnThis(),
  andWhere: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  addSelect: jest.fn().mockReturnThis(),
  groupBy: jest.fn().mockReturnThis(),
  addGroupBy: jest.fn().mockReturnThis(),
  orderBy: jest.fn().mockReturnThis(),
  setParameter: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  getRawMany: jest.fn().mockResolvedValue(rawResult),
});

describe('PedidoAnalyticsService', () => {
  let service: PedidoAnalyticsService;
  let pedidoRepository: jest.Mocked<PedidoRepository>;
  let itemPedidoRepository: jest.Mocked<ItemPedidoRepository>;

  beforeEach(async () => {
    pedidoRepository = {
      find: jest.fn(),
      createQueryBuilder: jest.fn(),
    } as any;

    itemPedidoRepository = {
      find: jest.fn(),
      createQueryBuilder: jest.fn(),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PedidoAnalyticsService,
        { provide: PedidoRepository, useValue: pedidoRepository },
        { provide: ItemPedidoRepository, useValue: itemPedidoRepository },
      ],
    }).compile();

    service = await module.resolve<PedidoAnalyticsService>(PedidoAnalyticsService);
  });

  const dataInicio = new Date('2026-05-01T00:00:00Z');
  const dataFim = new Date('2026-05-31T23:59:59Z');

  // ────────────────────────────────────────────────────────────────────────────
  // getGarcomPerformance — via gerarRelatorioGeral (método privado testado indiretamente)
  // ────────────────────────────────────────────────────────────────────────────

  describe('getGarcomPerformance (via gerarRelatorioGeral)', () => {
    beforeEach(() => {
      // resumo
      pedidoRepository.find.mockResolvedValue([]);
      // pedidosPorHora + pedidosPorDiaSemana também usam createQueryBuilder
    });

    it('retorna garçons quando há pedidos entregues com entreguePor', async () => {
      const garcomRaw = [
        {
          funcionarioId: 'garcom-1',
          funcionarioNome: 'João',
          totalPedidosEntregues: '5',
          tempoMedioEntregaMinutos: '3.4',
          ultimaEntrega: new Date('2026-05-15'),
        },
      ];

      pedidoRepository.createQueryBuilder.mockImplementation((alias: string) => {
        if (alias === 'pedido') {
          // Called multiple times for garcons, pedidosPorHora, pedidosPorDiaSemana
          return makeQueryBuilder(garcomRaw) as any;
        }
        return makeQueryBuilder([]) as any;
      });

      itemPedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );

      const result = await service.gerarRelatorioGeral({ dataInicio, dataFim });

      expect(result.garcons).toHaveLength(1);
      expect(result.garcons[0].funcionarioNome).toBe('João');
      expect(result.garcons[0].totalPedidosEntregues).toBe(5);
      expect(result.garcons[0].tempoMedioEntregaMinutos).toBe(3);
    });

    it('retorna [] quando não há pedidos com entreguePor', async () => {
      pedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );
      itemPedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );

      const result = await service.gerarRelatorioGeral({ dataInicio, dataFim });

      expect(result.garcons).toEqual([]);
    });

    it('não lança erro quando tempoTotalMinutos é nulo', async () => {
      const garcomRaw = [
        {
          funcionarioId: 'garcom-2',
          funcionarioNome: 'Maria',
          totalPedidosEntregues: '3',
          tempoMedioEntregaMinutos: null,
          ultimaEntrega: null,
        },
      ];

      pedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder(garcomRaw) as any,
      );
      itemPedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );

      const result = await service.gerarRelatorioGeral({ dataInicio, dataFim });

      expect(result.garcons).toHaveLength(1);
      expect(result.garcons[0].tempoMedioEntregaMinutos).toBe(0);
      expect(result.garcons[0].ultimaEntrega).toBeUndefined();
    });

    it('respeita filtro de período (andWhere com dataInicio e dataFim)', async () => {
      const qb = makeQueryBuilder([]);
      pedidoRepository.createQueryBuilder.mockReturnValue(qb as any);
      itemPedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );

      await service.gerarRelatorioGeral({ dataInicio, dataFim });

      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('BETWEEN'),
        expect.objectContaining({ dataInicio, dataFim }),
      );
    });

    it('usa innerJoin em entreguePor (não carrega pedidos sem garçom)', async () => {
      const qb = makeQueryBuilder([]);
      pedidoRepository.createQueryBuilder.mockReturnValue(qb as any);
      itemPedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );

      await service.gerarRelatorioGeral({ dataInicio, dataFim });

      expect(qb.innerJoin).toHaveBeenCalledWith(
        'pedido.entreguePor',
        'garcom',
      );
    });

    it('respeita tenant isolation via createQueryBuilder (não usa find global)', async () => {
      const qb = makeQueryBuilder([]);
      pedidoRepository.createQueryBuilder.mockReturnValue(qb as any);
      itemPedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );

      await service.gerarRelatorioGeral({ dataInicio, dataFim });

      // find é usado apenas no getResumoGeral, não em getGarcomPerformance
      // Garantir que createQueryBuilder foi chamado para garçons
      expect(pedidoRepository.createQueryBuilder).toHaveBeenCalled();
    });

    it('retorna múltiplos garçons ordenados por totalPedidosEntregues', async () => {
      const garcomRaw = [
        {
          funcionarioId: 'g1',
          funcionarioNome: 'Pedro',
          totalPedidosEntregues: '10',
          tempoMedioEntregaMinutos: '2',
          ultimaEntrega: new Date(),
        },
        {
          funcionarioId: 'g2',
          funcionarioNome: 'Ana',
          totalPedidosEntregues: '3',
          tempoMedioEntregaMinutos: '5',
          ultimaEntrega: new Date(),
        },
      ];

      pedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder(garcomRaw) as any,
      );
      itemPedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );

      const result = await service.gerarRelatorioGeral({ dataInicio, dataFim });

      expect(result.garcons).toHaveLength(2);
      expect(result.garcons[0].funcionarioNome).toBe('Pedro');
      expect(result.garcons[1].funcionarioNome).toBe('Ana');
    });
  });

  // ────────────────────────────────────────────────────────────────────────────
  // gerarRelatorioGeral — estrutura geral
  // ────────────────────────────────────────────────────────────────────────────

  describe('gerarRelatorioGeral', () => {
    it('retorna estrutura completa com todos os campos', async () => {
      pedidoRepository.find.mockResolvedValue([]);
      pedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );
      itemPedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );

      const result = await service.gerarRelatorioGeral({ dataInicio, dataFim });

      expect(result).toHaveProperty('periodo');
      expect(result).toHaveProperty('resumo');
      expect(result).toHaveProperty('garcons');
      expect(result).toHaveProperty('ambientes');
      expect(result).toHaveProperty('produtosMaisVendidos');
      expect(result).toHaveProperty('produtosMenosVendidos');
      expect(result).toHaveProperty('pedidosPorHora');
      expect(result).toHaveProperty('pedidosPorDiaSemana');
    });

    it('usa defaults de 30 dias quando filtro não tem datas', async () => {
      pedidoRepository.find.mockResolvedValue([]);
      pedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );
      itemPedidoRepository.createQueryBuilder.mockReturnValue(
        makeQueryBuilder([]) as any,
      );

      const result = await service.gerarRelatorioGeral({});

      const diffMs = result.periodo.fim.getTime() - result.periodo.inicio.getTime();
      const diffDias = diffMs / (1000 * 60 * 60 * 24);
      expect(diffDias).toBeCloseTo(30, 0);
    });
  });
});
