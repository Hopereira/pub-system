/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { GET } from './route';

jest.mock('@/lib/bff-config', () => ({
  BACKEND_URL: 'http://backend.test',
}));

describe('/api/proxy/plans/public', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('faz GET no backend publico sem credenciais e com no-store', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      new Response(JSON.stringify([{ code: 'BASIC', priceMonthly: 49, priceYearly: 499 }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const request = new NextRequest('http://localhost/api/proxy/plans/public', {
      headers: {
        cookie: 'access_token=secret',
        authorization: 'Bearer secret',
        accept: 'application/json',
      },
    });

    const response = await GET(request, {
      params: Promise.resolve({ path: ['plans', 'public'] }),
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'http://backend.test/plans/public',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        headers: expect.not.objectContaining({
          cookie: expect.any(String),
          authorization: expect.any(String),
          Authorization: expect.any(String),
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store, max-age=0');
    await expect(response.json()).resolves.toEqual([
      { code: 'BASIC', priceMonthly: 49, priceYearly: 499 },
    ]);
  });

  it('retorna erro sanitizado quando o backend falha', async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('connect ECONNREFUSED http://backend.test'));

    const request = new NextRequest('http://localhost/api/proxy/plans/public');
    const response = await GET(request, {
      params: Promise.resolve({ path: ['plans', 'public'] }),
    });
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(body.message).toBe('Não foi possível carregar os planos agora.');
    expect(JSON.stringify(body)).not.toContain('backend.test');
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
  });

  it('preserva credenciais e contrato das demais rotas do proxy', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 202,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const request = new NextRequest('http://localhost/api/proxy/payments/transactions', {
      headers: {
        cookie: 'access_token=secret',
        authorization: 'Bearer session-token',
        accept: 'application/json',
      },
    });

    const response = await GET(request, {
      params: Promise.resolve({ path: ['payments', 'transactions'] }),
    });
    const fetchOptions = (global.fetch as jest.Mock).mock.calls[0][1];

    expect(global.fetch).toHaveBeenCalledWith(
      'http://backend.test/payments/transactions',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          cookie: 'access_token=secret',
          authorization: 'Bearer session-token',
        }),
      }),
    );
    expect(fetchOptions).not.toHaveProperty('cache');
    expect(response.status).toBe(202);
    expect(response.headers.get('cache-control')).toBeNull();
    await expect(response.json()).resolves.toEqual({ ok: true });
  });
});
