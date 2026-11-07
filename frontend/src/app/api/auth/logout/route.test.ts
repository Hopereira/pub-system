/** @jest-environment node */
import { NextRequest } from 'next/server';
import { POST } from './route';

jest.mock('@/lib/bff-config', () => ({ BACKEND_URL: 'http://backend.test' }));

describe('/api/auth/logout BFF', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  const request = (headers: Record<string, string> = {}) => new NextRequest(
    'http://localhost/api/auth/logout',
    { method: 'POST', headers },
  );

  it('encaminha cookie e bearer ao backend e preserva o status upstream', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(null, { status: 200 }));

    const response = await POST(request({
      cookie: 'refresh_token=synthetic-refresh',
      authorization: 'Bearer synthetic-access',
    }));

    expect(response.status).toBe(200);
    expect(global.fetch).toHaveBeenCalledWith('http://backend.test/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'refresh_token=synthetic-refresh',
        Authorization: 'Bearer synthetic-access',
      },
      body: '{}',
    });
  });

  it('reescreve os cookies de revogação e limpa cookies antigos e locais', async () => {
    const upstream = new Response(null, { status: 200 });
    Object.assign(upstream.headers, {
      getSetCookie: () => [
        'refresh_token=; HttpOnly; Domain=backend.test; Path=/auth; Max-Age=0',
      ],
    });
    (global.fetch as jest.Mock).mockResolvedValueOnce(upstream);

    const response = await POST(request({ cookie: 'refresh_token=synthetic-refresh' }));
    const setCookie = response.headers.get('set-cookie') ?? '';

    expect(setCookie).toContain('Domain=.pubsystem.com.br; Path=/api/auth');
    expect(setCookie).toContain('access_token=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0; Domain=.pubsystem.com.br');
    expect(setCookie).toContain('refresh_token=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0; Domain=.pubsystem.com.br');
    expect(setCookie).toContain('access_token=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
    expect(setCookie).toContain('refresh_token=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0');
  });

  it('limpa os cookies locais e devolve sucesso se o backend estiver indisponível', async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('synthetic network failure'));

    const response = await POST(request());
    const setCookie = response.headers.get('set-cookie') ?? '';

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ message: 'Logout realizado' });
    expect(setCookie).toContain('access_token=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
    expect(setCookie).toContain('refresh_token=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0');
  });
});