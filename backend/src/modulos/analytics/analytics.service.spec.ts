import { AnalyticsService } from './analytics.service';
import { PedidoStatus } from '../pedido/enums/pedido-status.enum';

describe('AnalyticsService - pontuacao de garcons', () => {
  const garcom = { id: 'garcom-1', nome: 'Garcom Teste' };
  let itemPedidoRepository: { find: jest.Mock };
  let service: AnalyticsService;

  function criarItem(overrides: Record<string, any> = {}) {
    return {
      id: `item-${Math.random()}`,
      status: PedidoStatus.ENTREGUE,
      entregueEm: new Date(),
      garcomEntregaId: garcom.id,
      garcomEntrega: garcom,
      retiradoPorGarcomId: garcom.id,
      deixadoPorGarcomId: null,
      deixadoNoAmbienteEm: null,
      tempoReacaoMinutos: 1,
      tempoEntregaFinalMinutos: 1,
      produto: { ambiente: { id: 'ambiente-1' } },
      ...overrides,
    };
  }

  beforeEach(() => {
    itemPedidoRepository = { find: jest.fn() };
    service = new AnalyticsService({} as any, itemPedidoRepository as any, {} as any);
  });

  it('ranking e estatisticas retornam o mesmo total para o mesmo garcom e periodo', async () => {
    itemPedidoRepository.find.mockResolvedValue([criarItem(), criarItem()]);

    const ranking = await service.getRankingGarcons({ periodo: 'hoje' });
    const estatisticas = await service.getEstatisticasGarcom(garcom.id, {
      periodo: 'hoje',
    });

    expect(ranking.ranking[0].pontos).toBe(30);
    expect(estatisticas.pontos).toBe(30);
    expect(ranking.ranking[0].breakdownPontuacao.total).toBe(estatisticas.breakdownPontuacao.total);
  });

  it('2 entregas validas dentro do SLA retornam 30 pontos', async () => {
    itemPedidoRepository.find.mockResolvedValue([criarItem(), criarItem()]);

    const ranking = await service.getRankingGarcons({ periodo: 'hoje' });

    expect(ranking.ranking[0].breakdownPontuacao).toEqual(
      expect.objectContaining({
        entregasValidas: 2,
        pontosEntregas: 20,
        entregasDentroSLA: 2,
        pontosSLA: 10,
        total: 30,
      }),
    );
  });

  it('20 entregas com 13 dentro do SLA retornam 265 pontos', async () => {
    const itens = Array.from({ length: 20 }, (_, index) =>
      criarItem({ tempoReacaoMinutos: index < 13 ? 1 : 3 }),
    );
    itemPedidoRepository.find.mockResolvedValue(itens);

    const ranking = await service.getRankingGarcons({ periodo: 'hoje' });

    expect(ranking.ranking[0].pontos).toBe(265);
    expect(ranking.ranking[0].breakdownPontuacao).toEqual(
      expect.objectContaining({
        entregasValidas: 20,
        pontosEntregas: 200,
        entregasDentroSLA: 13,
        pontosSLA: 65,
        total: 265,
      }),
    );
  });

  it('pedido cancelado, cliente retirou e medalhas nao alteram pontos', async () => {
    itemPedidoRepository.find.mockResolvedValue([
      criarItem(),
      criarItem({ status: PedidoStatus.CANCELADO }),
      criarItem({ retiradoPorGarcomId: null }),
      criarItem({
        deixadoPorGarcomId: garcom.id,
        deixadoNoAmbienteEm: new Date(),
      }),
    ]);

    const ranking = await service.getRankingGarcons({ periodo: 'hoje' });

    expect(ranking.ranking[0].pontos).toBe(15);
    expect(ranking.ranking[0].medalhas).toEqual([]);
    expect(ranking.ranking[0].breakdownPontuacao.entregasValidas).toBe(1);
  });

  it('filtros hoje, semana e mes usam entregueEm como referencia do periodo', async () => {
    itemPedidoRepository.find.mockResolvedValue([criarItem()]);

    await service.getRankingGarcons({ periodo: 'hoje' });
    await service.getRankingGarcons({ periodo: 'semana' });
    await service.getRankingGarcons({ periodo: 'mes' });

    expect(itemPedidoRepository.find).toHaveBeenCalledTimes(3);
    for (const call of itemPedidoRepository.find.mock.calls) {
      expect(call[0].where).toEqual(
        expect.objectContaining({
          status: PedidoStatus.ENTREGUE,
          entregueEm: expect.any(Object),
        }),
      );
    }
  });

  it('usa intervalo inclusivo até um único agora e não pontua entregas futuras', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-10T12:00:00.000Z'));

    itemPedidoRepository.find.mockImplementation(async ({ where }: any) => {
      const range = where.entregueEm as { _type: string; _value: [Date, Date] };
      const [inicio, agora] = range._value;
      const itens = [
        criarItem({ id: 'antes', entregueEm: new Date(inicio.getTime() - 1) }),
        criarItem({ id: 'inicio', entregueEm: new Date(inicio) }),
        criarItem({ id: 'agora', entregueEm: new Date(agora) }),
        criarItem({ id: 'futuro-1ms', entregueEm: new Date(agora.getTime() + 1) }),
        criarItem({
          id: 'futuro-distante',
          entregueEm: new Date(agora.getTime() + 24 * 60 * 60 * 1000),
        }),
      ];

      return itens.filter(
        (item) => item.entregueEm >= inicio && item.entregueEm <= agora,
      );
    });

    try {
      const estatisticas = await service.getEstatisticasGarcom(garcom.id, {
        periodo: 'hoje',
      });
      const ranking = await service.getRankingGarcons({ periodo: 'hoje' });

      const chamadas = itemPedidoRepository.find.mock.calls.map(
        ([options]) => options.where.entregueEm as {
          _type: string;
          _value: [Date, Date];
        },
      );

      expect(chamadas).toHaveLength(2);
      for (const intervalo of chamadas) {
        expect(intervalo._type).toBe('between');
        expect(intervalo._value[1]).toEqual(new Date('2026-03-10T12:00:00.000Z'));
      }

      expect(estatisticas).toMatchObject({
        totalEntregas: 2,
        pontos: 30,
        breakdownPontuacao: { entregasValidas: 2, total: 30 },
      });
      expect(
        estatisticas.evolucaoDiaria.reduce(
          (total, dia) => total + dia.totalEntregas,
          0,
        ),
      ).toBe(2);
      expect(ranking.ranking[0]).toMatchObject({
        totalEntregas: 2,
        pontos: 30,
        breakdownPontuacao: { entregasValidas: 2, total: 30 },
      });
    } finally {
      jest.useRealTimers();
    }
  });
});
