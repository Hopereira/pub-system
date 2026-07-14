import { renderHook, waitFor } from '@testing-library/react';
import api from '@/services/api';
import { invalidatePlanFeaturesCache, usePlanFeatures } from './usePlanFeatures';

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
}));

const mockedApi = api as jest.Mocked<typeof api>;

function makeToken(payload: Record<string, unknown>) {
  const json = JSON.stringify(payload);
  const encoded = Buffer.from(json).toString('base64url');
  return `header.${encoded}.signature`;
}

function setSession(payload: Record<string, unknown>) {
  sessionStorage.setItem('access_token', makeToken(payload));
}

function planResponse(plano: string, tenantId: string) {
  return {
    plano,
    tenantId,
    features: { pedidos: true, analytics: plano !== 'FREE' },
    limits: {
      maxMesas: 5,
      maxFuncionarios: 2,
      maxProdutos: 30,
      maxAmbientes: 1,
      maxEventos: 0,
      storageGB: 1,
    },
    allFeatures: ['pedidos'],
  };
}

describe('usePlanFeatures tenant-scoped cache', () => {
  beforeEach(() => {
    invalidatePlanFeaturesCache();
    mockedApi.get.mockReset();
    sessionStorage.clear();
  });

  afterEach(() => {
    invalidatePlanFeaturesCache();
  });

  it('normaliza plano retornado pelo backend', async () => {
    setSession({ tenantId: 'tenant-a', sub: 'user-a', iat: 1 });
    mockedApi.get.mockResolvedValueOnce({ data: planResponse('enterprise', 'tenant-a') });

    const { result } = renderHook(() => usePlanFeatures());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.currentPlan).toBe('ENTERPRISE');
    expect(result.current.resolved).toBe(true);
  });

  it('erro usa fallback funcional sem declarar plano FREE', async () => {
    setSession({ tenantId: 'tenant-a', sub: 'user-a', iat: 1 });
    mockedApi.get.mockRejectedValueOnce({
      response: { data: { message: 'Falha ao carregar plano' } },
    });

    const { result } = renderHook(() => usePlanFeatures());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe('Falha ao carregar plano');
    expect(result.current.currentPlan).toBeNull();
    expect(result.current.isFree).toBe(false);
    expect(result.current.resolved).toBe(false);
    expect(result.current.hasFeature('pedidos')).toBe(true);
  });

  it('cache do tenant A nao serve tenant B', async () => {
    mockedApi.get
      .mockResolvedValueOnce({ data: planResponse('PRO', 'tenant-a') })
      .mockResolvedValueOnce({ data: planResponse('FREE', 'tenant-b') });

    setSession({ tenantId: 'tenant-a', sub: 'user-a', iat: 1 });
    const first = renderHook(() => usePlanFeatures());
    await waitFor(() => expect(first.result.current.currentPlan).toBe('PRO'));
    first.unmount();

    setSession({ tenantId: 'tenant-b', sub: 'user-b', iat: 1 });
    const second = renderHook(() => usePlanFeatures());
    await waitFor(() => expect(second.result.current.currentPlan).toBe('FREE'));

    expect(mockedApi.get).toHaveBeenCalledTimes(2);
  });

  it('inflight do tenant A nao serve tenant B', async () => {
    let resolveA!: (value: unknown) => void;
    const pendingA = new Promise((resolve) => {
      resolveA = resolve;
    });

    mockedApi.get
      .mockReturnValueOnce(pendingA as any)
      .mockResolvedValueOnce({ data: planResponse('BASIC', 'tenant-b') });

    setSession({ tenantId: 'tenant-a', sub: 'user-a', iat: 1 });
    const first = renderHook(() => usePlanFeatures());

    setSession({ tenantId: 'tenant-b', sub: 'user-b', iat: 1 });
    const second = renderHook(() => usePlanFeatures());
    await waitFor(() => expect(second.result.current.currentPlan).toBe('BASIC'));

    resolveA({ data: planResponse('PRO', 'tenant-a') });
    await waitFor(() => expect(first.result.current.currentPlan).toBe('PRO'));

    expect(mockedApi.get).toHaveBeenCalledTimes(2);
  });

  it('evento de logout limpa cache da sessao', async () => {
    mockedApi.get
      .mockResolvedValueOnce({ data: planResponse('PRO', 'tenant-a') })
      .mockResolvedValueOnce({ data: planResponse('FREE', 'tenant-a') });

    setSession({ tenantId: 'tenant-a', sub: 'user-a', iat: 1 });
    const first = renderHook(() => usePlanFeatures());
    await waitFor(() => expect(first.result.current.currentPlan).toBe('PRO'));
    window.dispatchEvent(new CustomEvent('authTokenChanged', { detail: { hasToken: false } }));
    first.unmount();

    const second = renderHook(() => usePlanFeatures());
    await waitFor(() => expect(second.result.current.currentPlan).toBe('FREE'));

    expect(mockedApi.get).toHaveBeenCalledTimes(2);
  });
});
