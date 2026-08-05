/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { POST } from './route';

jest.mock('@/lib/bff-config', () => ({ BACKEND_URL: 'http://backend.test' }));

describe('/api/auth/demo-login BFF', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    global.fetch = jest.fn();
    process.env = {
      ...originalEnv,
      DEMO_EMAIL: 'demo@example.test',
      DEMO_PASSWORD: 'demo-password-placeholder',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  const request = (tenantSlug = 'pub-demo') => new NextRequest('http://localhost/api/auth/demo-login', {
    method: 'POST',
    body: JSON.stringify({ tenantSlug }),
    headers: { 'content-type': 'application/json', 'user-agent': 'jest' },
  });

  it('bloqueia tenants diferentes de pub-demo sem chamar o backend', async () => {
    const response = await POST(request('tenant-real'));

    expect(response.status).toBe(404);
    expect(global.fetch).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      statusCode: 404,
      message: 'Não foi possível acessar a demonstração agora.',
    });
  });

  it('falha fechado quando credenciais server-side estão ausentes', async () => {
    delete process.env.DEMO_PASSWORD;

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(global.fetch).not.toHaveBeenCalled();
    await expect(response.text()).resolves.not.toContain('DEMO_PASSWORD');
  });

  it('chama o login normal do backend com slug fixo e preserva cookies sem retornar senha', async () => {
    const upstream = new Response(JSON.stringify({ access_token: 'test-access-token', user: { cargo: 'ADMIN' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    (upstream.headers as any).getSetCookie = () => ['refresh_token=new; Path=/auth; HttpOnly'];
    (global.fetch as jest.Mock).mockResolvedValueOnce(upstream);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('Path=/api/auth');
    expect(global.fetch).toHaveBeenCalledWith('http://backend.test/auth/login', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'x-tenant-slug': 'pub-demo' }),
    }));

    const backendBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(backendBody).toEqual({ email: 'demo@example.test', senha: 'demo-password-placeholder' });
    await expect(response.json()).resolves.toEqual({ access_token: 'test-access-token', user: { cargo: 'ADMIN' } });
  });
});
