/** @jest-environment node */
import { NextRequest } from 'next/server';
import { POST } from './route';

jest.mock('@/lib/bff-config', () => ({ BACKEND_URL: 'http://backend.test' }));

describe('/api/auth/refresh BFF', () => {
  beforeEach(() => { global.fetch = jest.fn(); jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => jest.restoreAllMocks());
  const request = () => new NextRequest('http://localhost/api/auth/refresh', { method: 'POST', headers: { cookie: 'refresh_token=test' } });

  it('preserva JSON 401 e encaminha cookie válido explicitamente', async () => {
    const upstream = new Response(JSON.stringify({ message: 'Sessão expirada' }), { status: 401, headers: { 'content-type': 'application/json', 'set-cookie': 'refresh_token=new; Path=/auth' } });
    (upstream.headers as any).getSetCookie = () => ['refresh_token=new; Path=/auth'];
    (global.fetch as jest.Mock).mockResolvedValueOnce(upstream);
    const response = await POST(request());
    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toContain('Path=/api/auth');
    await expect(response.json()).resolves.toEqual({ message: 'Sessão expirada' });
  });

  it.each([502, 503, 522, 523])('sanitiza HTML e preserva %i', async status => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response('<html>error</html>', { status, headers: { 'content-type': 'text/html' } }));
    const response = await POST(request());
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain('<html>');
  });

  it.each([{ name: 'AbortError', status: 504 }, { code: 'ECONNREFUSED', status: 503 }, { code: 'ENOTFOUND', status: 503 }])('classifica falha de rede', async error => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(Object.assign(new Error('fetch failed'), error));
    expect((await POST(request())).status).toBe(error.status);
  });

  it.each([500, 504])('preserva JSON HTTP %i', async status => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: status, message: 'erro controlado' }), { status, headers: { 'content-type': 'application/json' } }));
    const response = await POST(request());
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ statusCode: status, message: 'erro controlado' });
  });

  it('sanitiza JSON inválido e corpo vazio sem expor conteúdo upstream', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response('{invalid', { status: 500, headers: { 'content-type': 'application/json' } }));
    const invalid = await POST(request());
    await expect(invalid.json()).resolves.toEqual(expect.objectContaining({ statusCode: 500 }));
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(null, { status: 500 }));
    const empty = await POST(request());
    await expect(empty.json()).resolves.toEqual(expect.objectContaining({ statusCode: 500 }));
  });
});
