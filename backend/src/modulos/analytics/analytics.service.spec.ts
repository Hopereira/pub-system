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
});
