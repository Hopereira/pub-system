import {
  getAllComandas,
  getComandasAbertas,
  abrirComanda,
  abrirComandaPublica,
  recuperarComandaPublica,
  getComandaById,
  getComandaAbertaPorMesa,
  searchComandas,
  fecharComanda,
  getPublicComandaById,
  issuePublicComandaAccess,
  updateComanda,
  getComandasByPontoEntrega,
} from '../comandaService';
import api, { publicApi } from '../api';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
  },
  publicApi: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
  },
  getTenantSlugFromHostname: jest.fn(() => null),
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

describe('comandaService', () => {
  const mockComanda = {
    id: 'comanda-uuid-1',
    numero: 'CMD-001',
    status: 'ABERTA',
    cliente: { id: 'cliente-1', nome: 'João' },
    mesa: { id: 'mesa-1', numero: 1 },
    pontoEntrega: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .requireMock('@/lib/public-comanda-capability')
      .getPublicComandaCapabilityHeaders.mockReturnValue({});
  });

  describe('getAllComandas', () => {
    it('deve buscar todas as comandas', async () => {
      (api.get as jest.Mock).mockResolvedValue({ data: [mockComanda] });

      const result = await getAllComandas();

      expect(api.get).toHaveBeenCalledWith('/comandas', {
        params: {
          limit: 100,
          sortBy: 'dataAbertura',
          sortOrder: 'DESC',
        },
      });
      expect(result).toHaveLength(1);
    });
  });

  describe('getComandasAbertas', () => {
    it('deve buscar comandas abertas', async () => {
      (api.get as jest.Mock).mockResolvedValue({ data: [mockComanda] });

      const result = await getComandasAbertas();

      expect(api.get).toHaveBeenCalledWith('/comandas/search');
      expect(result).toHaveLength(1);
    });
  });

  describe('abrirComanda', () => {
    it('deve abrir comanda autenticada', async () => {
      (api.post as jest.Mock).mockResolvedValue({ data: mockComanda });

      const result = await abrirComanda({ clienteId: 'cliente-1' });

      expect(api.post).toHaveBeenCalledWith('/comandas', { clienteId: 'cliente-1' });
      expect(result).toEqual(mockComanda);
    });
  });

  describe('abrirComandaPublica', () => {
    it('deve abrir comanda pública', async () => {
      const response = {
        comanda: mockComanda,
        publicAccessToken: 'fake-capability-token',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      };
      (publicApi.post as jest.Mock).mockResolvedValue({ data: response });

      const result = await abrirComandaPublica({ clienteId: 'cliente-1' });

      expect(publicApi.post).toHaveBeenCalledWith('/comandas/public', { clienteId: 'cliente-1' });
      expect(result).toEqual(response);
    });
  });

  describe('getComandaById', () => {
    it('deve buscar comanda por ID', async () => {
      (api.get as jest.Mock).mockResolvedValue({ data: mockComanda });

      const result = await getComandaById('comanda-uuid-1');

      expect(api.get).toHaveBeenCalledWith('/comandas/comanda-uuid-1', expect.any(Object));
      expect(result).toEqual(mockComanda);
    });
  });

  describe('recuperarComandaPublica', () => {
    it('busca a comanda pública usando publicApi e envia o termo como q', async () => {
      (publicApi.get as jest.Mock).mockResolvedValue({ data: mockComanda });

      const result = await recuperarComandaPublica('12345678901');

      expect(publicApi.get).toHaveBeenCalledWith('/comandas/recuperar', {
        params: { q: '12345678901' },
      });
      expect(api.get).not.toHaveBeenCalledWith('/comandas/recuperar', expect.anything());
      expect(result).toEqual(mockComanda);
    });

    it('envia o slug explícito no header sem alterar o parâmetro q', async () => {
      (publicApi.get as jest.Mock).mockResolvedValue({ data: mockComanda });

      await recuperarComandaPublica('12345678901', ' tenant-a ');

      expect(publicApi.get).toHaveBeenCalledWith('/comandas/recuperar', {
        params: { q: '12345678901' },
        headers: { 'X-Tenant-ID': 'tenant-a' },
      });
    });

    it('permite tenant explícito igual ao tenant do hostname', async () => {
      const mockedApi = jest.requireMock('../api');
      mockedApi.getTenantSlugFromHostname.mockReturnValue('tenant-a');
      (publicApi.get as jest.Mock).mockResolvedValue({ data: mockComanda });

      await recuperarComandaPublica('12345678901', 'tenant-a');

      expect(publicApi.get).toHaveBeenCalledWith('/comandas/recuperar', {
        params: { q: '12345678901' },
        headers: { 'X-Tenant-ID': 'tenant-a' },
      });
    });

    it('recusa conflito entre tenant da URL e tenant do hostname', async () => {
      const mockedApi = jest.requireMock('../api');
      mockedApi.getTenantSlugFromHostname.mockReturnValue('tenant-a');

      await expect(recuperarComandaPublica('12345678901', 'tenant-b')).rejects.toThrow(
        'Não foi possível validar o estabelecimento para esta recuperação.',
      );
      expect(publicApi.get).not.toHaveBeenCalled();
    });
  });

  describe('getComandaAbertaPorMesa', () => {
    it('deve buscar comanda aberta por mesa', async () => {
      (api.get as jest.Mock).mockResolvedValue({ data: mockComanda });

      const result = await getComandaAbertaPorMesa('mesa-1');

      expect(api.get).toHaveBeenCalledWith('/comandas/mesa/mesa-1/aberta');
      expect(result).toEqual(mockComanda);
    });
  });

  describe('searchComandas', () => {
    it('deve buscar comandas por termo', async () => {
      (api.get as jest.Mock).mockResolvedValue({ data: [mockComanda] });

      const result = await searchComandas('João');

      expect(api.get).toHaveBeenCalledWith('/comandas/search', { params: { term: 'João' } });
      expect(result).toHaveLength(1);
    });

    it('deve retornar array vazio se termo vazio', async () => {
      const result = await searchComandas('');

      expect(api.get).not.toHaveBeenCalled();
      expect(result).toEqual([]);
    });
  });

  describe('fecharComanda', () => {
    it('deve fechar comanda', async () => {
      const comandaFechada = { ...mockComanda, status: 'FECHADA' };
      (api.patch as jest.Mock).mockResolvedValue({ data: comandaFechada });

      const result = await fecharComanda('comanda-uuid-1', {
        formaPagamento: 'PIX',
      });

      expect(api.patch).toHaveBeenCalledWith('/comandas/comanda-uuid-1/fechar', {
        formaPagamento: 'PIX',
      });
      expect(result.status).toBe('FECHADA');
    });
  });

  describe('getPublicComandaById', () => {
    it('deve buscar comanda pública', async () => {
      (publicApi.get as jest.Mock).mockResolvedValue({ data: mockComanda });

      const result = await getPublicComandaById('comanda-uuid-1');

      expect(publicApi.get).toHaveBeenCalledWith('/comandas/comanda-uuid-1/public', {
        headers: {},
      });
      expect(result).toEqual(mockComanda);
    });

    it('envia a capability da comanda solicitada', async () => {
      const headers = { 'X-Public-Comanda-Token': 'token-comanda-uuid-1' };
      jest
        .requireMock('@/lib/public-comanda-capability')
        .getPublicComandaCapabilityHeaders.mockReturnValue(headers);
      (publicApi.get as jest.Mock).mockResolvedValue({ data: mockComanda });

      await getPublicComandaById('comanda-uuid-1');

      expect(
        jest.requireMock('@/lib/public-comanda-capability').getPublicComandaCapabilityHeaders,
      ).toHaveBeenCalledWith('comanda-uuid-1');
      expect(publicApi.get).toHaveBeenCalledWith('/comandas/comanda-uuid-1/public', { headers });
    });

    it('deve retornar null em caso de erro', async () => {
      (publicApi.get as jest.Mock).mockRejectedValue(new Error('Not found'));

      const result = await getPublicComandaById('invalid-id');

      expect(result).toBeNull();
    });
  });

  describe('issuePublicComandaAccess', () => {
    it('emite a capability usando a API autenticada do funcionário', async () => {
      const response = {
        comandaId: 'comanda-uuid-1',
        publicAccessToken: 'synthetic-token',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      };
      (api.post as jest.Mock).mockResolvedValue({ data: response });

      await expect(issuePublicComandaAccess('comanda-uuid-1')).resolves.toEqual(response);
      expect(api.post).toHaveBeenCalledWith('/comandas/comanda-uuid-1/public-token');
      expect(publicApi.post).not.toHaveBeenCalled();
    });
  });

  describe('updateComanda', () => {
    it('deve atualizar local da comanda', async () => {
      (publicApi.patch as jest.Mock).mockResolvedValue({ data: mockComanda });

      const result = await updateComanda('comanda-uuid-1', { mesaId: 'mesa-2' });

      expect(publicApi.patch).toHaveBeenCalledWith('/comandas/comanda-uuid-1/local', {
        mesaId: 'mesa-2',
      }, { headers: {} });
      expect(result).toEqual(mockComanda);
    });
  });

  describe('getComandasByPontoEntrega', () => {
    it('deve filtrar comandas por ponto de entrega', async () => {
      const comandaComPonto = {
        ...mockComanda,
        pontoEntrega: { id: 'ponto-1' },
      };
      (api.get as jest.Mock).mockResolvedValue({ data: [comandaComPonto, mockComanda] });

      const result = await getComandasByPontoEntrega('ponto-1');

      expect(result).toHaveLength(1);
      expect(result[0].pontoEntrega?.id).toBe('ponto-1');
    });
  });
});
