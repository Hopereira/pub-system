import api, { publicApi } from '../api';
import {
  getPontosEntrega,
  getPontosEntregaAtivosPublic,
  updatePontoComanda,
} from '../pontoEntregaService';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    patch: jest.fn(),
  },
  publicApi: {
    get: jest.fn(),
    patch: jest.fn(),
  },
}));

jest.mock('@/lib/public-comanda-capability', () => ({
  getPublicComandaCapabilityHeaders: jest.fn(),
}));

jest.mock('@/lib/logger', () => ({
  logger: {
    log: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
  },
}));

describe('pontoEntregaService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .requireMock('@/lib/public-comanda-capability')
      .getPublicComandaCapabilityHeaders.mockReturnValue({
        'X-Public-Comanda-Token': 'token-comanda-b',
      });
  });

  it('atualiza o ponto da comanda na publicApi com capability request-scoped', async () => {
    const payload = { pontoEntregaId: 'ponto-b', agregados: [] };
    (publicApi.patch as jest.Mock).mockResolvedValue({ data: { id: 'comanda-b' } });

    await updatePontoComanda('comanda-b', payload);

    expect(publicApi.patch).toHaveBeenCalledWith('/comandas/comanda-b/ponto-entrega', payload, {
      headers: { 'X-Public-Comanda-Token': 'token-comanda-b' },
    });
    expect(api.patch).not.toHaveBeenCalled();
    expect(
      jest.requireMock('@/lib/public-comanda-capability').getPublicComandaCapabilityHeaders,
    ).toHaveBeenCalledWith('comanda-b');
  });

  it('mantém a listagem pública de pontos na publicApi', async () => {
    (publicApi.get as jest.Mock).mockResolvedValue({ data: [] });

    await getPontosEntregaAtivosPublic();

    expect(publicApi.get).toHaveBeenCalledWith('/pontos-entrega/publicos/ativos');
  });

  it('mantém a listagem administrativa na api autenticada', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: [] });

    await getPontosEntrega();

    expect(api.get).toHaveBeenCalledWith('/pontos-entrega');
    expect(publicApi.get).not.toHaveBeenCalled();
  });
});
