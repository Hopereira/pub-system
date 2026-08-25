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

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(body.message).toBe('Não foi possível carregar os planos agora.');
    expect(JSON.stringify(body)).not.toContain('backend.test');
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
  });

  it.each([502, 503, 522, 523])('preserva status %i e sanitiza HTML upstream', async (status) => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response('<html>Cloudflare error</html>', {
      status,
      headers: { 'content-type': 'text/html', 'cf-ray': 'test-ray' },
    }));

    const request = new NextRequest('http://localhost/api/proxy/plans/public');
    const response = await GET(request, { params: Promise.resolve({ path: ['plans', 'public'] }) });

    expect(response.status).toBe(status);
    expect(response.headers.get('content-type')).toContain('application/json');
    await expect(response.json()).resolves.toEqual({
      statusCode: status,
      message: 'O servidor está temporariamente indisponível. Tente novamente em alguns instantes.',
    });
  });

  it('preserva 204 sem body nem content-type', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(null, { status: 204, headers: { 'content-type': 'application/json' } }));
    const response = await GET(new NextRequest('http://localhost/api/proxy/example'), { params: Promise.resolve({ path: ['example'] }) });
    expect(response.status).toBe(204);
    expect(response.headers.get('content-type')).toBeNull();
    expect(response.headers.get('content-length')).toBeNull();
    await expect(response.text()).resolves.toBe('');
  });

  it.each(['ECONNREFUSED', 'ENOTFOUND'])('classifica %s como indisponibilidade 503', async (code) => {
    const error = Object.assign(new Error('fetch failed'), { code });
    (global.fetch as jest.Mock).mockRejectedValueOnce(error);
    const response = await GET(new NextRequest('http://localhost/api/proxy/example'), { params: Promise.resolve({ path: ['example'] }) });
    expect(response.status).toBe(503);
  });

  it('classifica AbortError como timeout 504', async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    const response = await GET(new NextRequest('http://localhost/api/proxy/example'), { params: Promise.resolve({ path: ['example'] }) });
    expect(response.status).toBe(504);
  });

  it('não encaminha Set-Cookie upstream no proxy genérico', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'unsafe=value' } }));
    const response = await GET(new NextRequest('http://localhost/api/proxy/example'), { params: Promise.resolve({ path: ['example'] }) });
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('remove headers hop-by-hop e preserva headers seguros após recriar o body', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        'content-type': 'application/json', 'content-length': '999', 'content-encoding': 'gzip',
        connection: 'keep-alive', 'keep-alive': 'timeout=5', 'proxy-authenticate': 'Basic',
        'proxy-authorization': 'Basic abc', te: 'trailers', trailer: 'x-trailer',
        'transfer-encoding': 'chunked', upgrade: 'websocket', 'set-cookie': 'unsafe=value',
        'cache-control': 'public, max-age=60', etag: '"safe"', 'x-request-id': 'request-safe',
      },
    }));
    const response = await GET(new NextRequest('http://localhost/api/proxy/example'), { params: Promise.resolve({ path: ['example'] }) });
    for (const name of ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'set-cookie', 'content-length', 'content-encoding']) {
      expect(response.headers.get(name)).toBeNull();
    }
    expect(response.headers.get('cache-control')).toBe('public, max-age=60');
    expect(response.headers.get('etag')).toBe('"safe"');
    expect(response.headers.get('x-request-id')).toBe('request-safe');
  });

  it('keeps an empty 200 response bodyless and gives empty 5xx a safe envelope', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(null, { status: 200 }));
    const emptySuccess = await GET(new NextRequest('http://localhost/api/proxy/example'), { params: Promise.resolve({ path: ['example'] }) });
    expect(emptySuccess.status).toBe(200);
    expect(emptySuccess.headers.get('content-type')).toBeNull();
    await expect(emptySuccess.text()).resolves.toBe('');

    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(null, { status: 500 }));
    const emptyError = await GET(new NextRequest('http://localhost/api/proxy/example'), { params: Promise.resolve({ path: ['example'] }) });
    await expect(emptyError.json()).resolves.toEqual({ statusCode: 500, message: 'O servidor retornou uma resposta inválida. Tente novamente em alguns instantes.' });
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

  it('encaminha o header de capability público sem depender do casing', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const request = new NextRequest('http://localhost/api/proxy/comandas/comanda-a/public', {
      headers: { 'X-Public-Comanda-Token': 'capability-test-token' },
    });

    await GET(request, {
      params: Promise.resolve({ path: ['comandas', 'comanda-a', 'public'] }),
    });

    const fetchHeaders = (global.fetch as jest.Mock).mock.calls[0][1].headers as Record<string, string>;
    const capabilityHeader = Object.entries(fetchHeaders).find(
      ([name]) => name.toLowerCase() === 'x-public-comanda-token',
    );

    expect(capabilityHeader?.[1]).toBe('capability-test-token');
  });

  it('encaminha X-Tenant-ID para o backend no proxy público', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'comanda-a' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const request = new NextRequest('http://localhost/api/proxy/comandas/recuperar?q=12345678901', {
      headers: { 'X-Tenant-ID': 'tenant-a' },
    });

    await GET(request, {
      params: Promise.resolve({ path: ['comandas', 'recuperar'] }),
    });

    const fetchHeaders = (global.fetch as jest.Mock).mock.calls[0][1].headers as Record<string, string>;
    const tenantHeader = Object.entries(fetchHeaders).find(
      ([name]) => name.toLowerCase() === 'x-tenant-id',
    );

    expect(tenantHeader?.[1]).toBe('tenant-a');
  });
});
