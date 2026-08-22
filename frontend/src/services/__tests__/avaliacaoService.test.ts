import api, { publicApi } from '../api';
import {
  createAvaliacao,
  getAvaliacoes,
  getEstatisticasDoDia,
  getEstatisticasSatisfacao,
} from '../avaliacaoService';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
  publicApi: {
    get: jest.fn(),
    post: jest.fn(),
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
  },
}));

describe('avaliacaoService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .requireMock('@/lib/public-comanda-capability')
      .getPublicComandaCapabilityHeaders.mockReturnValue({
        'X-Public-Comanda-Token': 'token-comanda-a',
      });
  });

  it('cria avaliação na publicApi com capability da comanda', async () => {
    const payload = { comandaId: 'comanda-a', nota: 5, comentario: 'ótimo' };
    const response = { id: 'avaliacao-a', ...payload };
    (publicApi.post as jest.Mock).mockResolvedValue({ data: response });

    await expect(createAvaliacao(payload)).resolves.toEqual(response);

    expect(publicApi.post).toHaveBeenCalledWith('/avaliacoes', payload, {
      headers: { 'X-Public-Comanda-Token': 'token-comanda-a' },
    });
    expect(api.post).not.toHaveBeenCalled();
    expect(
      jest.requireMock('@/lib/public-comanda-capability').getPublicComandaCapabilityHeaders,
    ).toHaveBeenCalledWith('comanda-a');
  });

  it('mantém leituras administrativas na api autenticada', async () => {
    (api.get as jest.Mock)
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: { mediaSatisfacao: 4, taxaSatisfacao: 80 } })
      .mockResolvedValueOnce({ data: { mediaSatisfacao: 4, taxaSatisfacao: 80 } });

    await getAvaliacoes();
    await getEstatisticasSatisfacao();
    await getEstatisticasDoDia();

    expect(api.get).toHaveBeenNthCalledWith(1, '/avaliacoes', { params: {} });
    expect(api.get).toHaveBeenNthCalledWith(2, '/avaliacoes/estatisticas', { params: {} });
    expect(api.get).toHaveBeenNthCalledWith(3, '/avaliacoes/estatisticas/hoje');
    expect(publicApi.get).not.toHaveBeenCalled();
  });
});
