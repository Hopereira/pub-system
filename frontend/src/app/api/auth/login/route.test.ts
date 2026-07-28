/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { POST } from './route';

jest.mock('@/lib/bff-config', () => ({ BACKEND_URL: 'http://backend.test' }));

describe('/api/auth/login BFF', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const request = () => new NextRequest('http://localhost/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'user@example.test', senha: 'not-a-real-password' }),
    headers: { 'content-type': 'application/json' },
  });

  it.each([502, 503, 522, 523])('preserva status %i e nunca expõe HTML upstream', async (status) => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response('<html>upstream error</html>', {
      status,
      headers: { 'content-type': 'text/html', 'cf-ray': 'test-ray' },
    }));

    const response = await POST(request());

    expect(response.status).toBe(status);
    expect(response.headers.get('content-type')).toContain('application/json');
    await expect(response.json()).resolves.toEqual({
      statusCode: status,
      message: 'O servidor está temporariamente indisponível. Tente novamente em alguns instantes.',
    });
  });

  it('preserva uma resposta JSON 401 de credenciais inválidas', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(JSON.stringify({
      statusCode: 401,
      message: 'Credenciais inválidas',
    }), { status: 401, headers: { 'content-type': 'application/json' } }));

    const response = await POST(request());

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ statusCode: 401, message: 'Credenciais inválidas' });
  });

  it('preserva sucesso JSON e encaminha apenas o cookie previsto pelo contrato', async () => {
    const upstream = new Response(JSON.stringify({ access_token: 'test-access-token' }), { status: 200, headers: { 'content-type': 'application/json' } });
    (upstream.headers as any).getSetCookie = () => ['refresh_token=new; Path=/auth; HttpOnly'];
    (global.fetch as jest.Mock).mockResolvedValueOnce(upstream);
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('Path=/api/auth');
    await expect(response.json()).resolves.toEqual({ access_token: 'test-access-token' });
  });

  it.each([{ name: 'AbortError', status: 504 }, { code: 'ECONNREFUSED', status: 503 }, { code: 'ENOTFOUND', status: 503 }])('maps $status without exposing network details', async error => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(Object.assign(new Error('fetch failed'), error));
    const response = await POST(request());
    expect(response.status).toBe(error.status);
    expect(await response.text()).not.toContain('fetch failed');
  });

  it('não transforma JSON inválido em erro 500 nem grava cookie de token', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response('{not-json', {
      status: 500,
      headers: { 'content-type': 'application/json' },
    }));

    const response = await POST(request());

    expect(response.status).toBe(500);
    expect(response.headers.get('set-cookie')).toBeNull();
    await expect(response.json()).resolves.toEqual({
      statusCode: 500,
      message: 'O servidor retornou uma resposta inválida. Tente novamente em alguns instantes.',
    });
  });

  it('classifica falha de conexão sem vazar detalhes internos', async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('connect ECONNREFUSED backend.test'));

    const response = await POST(request());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      statusCode: 503,
      message: 'Não foi possível conectar ao servidor agora. Tente novamente em alguns instantes.',
    });
  });
});
