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

  const requestWithBody = (body: unknown) => new NextRequest('http://localhost/api/auth/demo-login', {
    method: 'POST',
    body: JSON.stringify(body),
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

  it('bloqueia tenant ausente sem chamar o backend', async () => {
    const response = await POST(requestWithBody({}));

    expect(response.status).toBe(404);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('ignora e-mail e senha enviados pelo cliente e usa apenas env server-side', async () => {
    const upstream = new Response(JSON.stringify({ access_token: 'test-access-token', user: { cargo: 'ADMIN' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    (upstream.headers as any).getSetCookie = () => ['refresh_token=new; Path=/auth; HttpOnly'];
    (global.fetch as jest.Mock).mockResolvedValueOnce(upstream);

    const response = await POST(requestWithBody({
      tenantSlug: 'pub-demo',
      email: 'attacker@example.test',
      senha: 'client-password',
    }));

    expect(response.status).toBe(200);
    expect(global.fetch).toHaveBeenCalledWith('http://backend.test/auth/login', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'x-tenant-slug': 'pub-demo' }),
    }));

    const backendBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(backendBody).toEqual({ email: 'demo@example.test', senha: 'demo-password-placeholder' });
  });

  it('preserva cookies e retorna payload sanitizado sem email nem senha', async () => {
    const upstream = new Response(JSON.stringify({
      access_token: 'test-access-token',
      refresh_token: 'must-not-leak',
      user: {
        id: 'user-1',
        nome: 'Demo',
        email: 'demo@example.test',
        cargo: 'ADMIN',
        senha: 'hash',
        empresaId: 'empresa-1',
      },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    (upstream.headers as any).getSetCookie = () => ['refresh_token=new; Path=/auth; HttpOnly'];
    (global.fetch as jest.Mock).mockResolvedValueOnce(upstream);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('Path=/api/auth');
    await expect(response.clone().json()).resolves.toEqual({
      access_token: 'test-access-token',
      user: { id: 'user-1', nome: 'Demo', cargo: 'ADMIN', empresaId: 'empresa-1' },
    });
    await expect(response.text()).resolves.not.toContain('demo@example.test');
  });

  it.each([401, 502, 503])('retorna erro genérico para falha upstream %i', async (status) => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(JSON.stringify({
      statusCode: status,
      message: 'internal upstream detail',
    }), { status, headers: { 'content-type': 'application/json' } }));

    const response = await POST(request());

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({
      statusCode: status,
      message: 'Não foi possível acessar a demonstração agora.',
    });
  });

  it('retorna erro genérico quando backend não devolve token', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(JSON.stringify({ user: { cargo: 'ADMIN' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));

    const response = await POST(request());

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      statusCode: 502,
      message: 'Não foi possível acessar a demonstração agora.',
    });
  });

  it('retorna 503 genérico quando o backend está indisponível', async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('connect ECONNREFUSED backend.test'));

    const response = await POST(request());

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.not.toContain('ECONNREFUSED');
  });
});
