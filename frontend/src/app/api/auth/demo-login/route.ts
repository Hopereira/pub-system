import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL } from '@/lib/bff-config';
import { fetchBffAuth, networkErrorStatus, parseUpstreamResponse } from '@/lib/bff-upstream-response';

const API_URL = BACKEND_URL;
const DEMO_TENANT_SLUG = 'pub-demo';
const GENERIC_DEMO_LOGIN_ERROR = 'Não foi possível acessar a demonstração agora.';

function buildDemoLoginError(status: number) {
  return NextResponse.json(
    { statusCode: status, message: GENERIC_DEMO_LOGIN_ERROR },
    { status },
  );
}

function appendLoginCookies(response: NextResponse, backendResponse: Response, accessToken?: string) {
  const setCookieHeaders = backendResponse.headers.getSetCookie?.() || [];
  for (const cookie of setCookieHeaders) {
    let rewritten = cookie.replace(/;\s*Domain=[^;]*/gi, '');
    rewritten = rewritten.replace(/;\s*Path=\/auth\b/gi, '; Path=/api/auth');
    response.headers.append('Set-Cookie', rewritten);
  }

  if (accessToken && !setCookieHeaders.some((cookie) => cookie.includes('access_token'))) {
    response.headers.append('Set-Cookie', `access_token=${accessToken}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=3600`);
  }
}

function sanitizeDemoLoginPayload(data: unknown) {
  if (!data || typeof data !== 'object') {
    return data;
  }

  const record = data as Record<string, unknown>;
  const user = record.user && typeof record.user === 'object'
    ? record.user as Record<string, unknown>
    : null;

  return {
    access_token: record.access_token,
    expires_in: record.expires_in,
    tenant_id: record.tenant_id,
    user: user ? {
      id: user.id,
      nome: user.nome,
      cargo: user.cargo,
      role: user.role,
      empresaId: user.empresaId,
      ambienteId: user.ambienteId,
    } : undefined,
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const tenantSlug = typeof body?.tenantSlug === 'string' ? body.tenantSlug : null;

    if (tenantSlug !== DEMO_TENANT_SLUG) {
      return buildDemoLoginError(404);
    }

    const demoEmail = process.env.DEMO_EMAIL;
    const demoPassword = process.env.DEMO_PASSWORD;

    if (!demoEmail || !demoPassword) {
      return buildDemoLoginError(503);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-tenant-slug': DEMO_TENANT_SLUG,
    };

    const forwardedFor = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip');
    if (forwardedFor) {
      headers['x-forwarded-for'] = forwardedFor;
    }

    const userAgent = request.headers.get('user-agent');
    if (userAgent) {
      headers['user-agent'] = userAgent;
    }

    const backendResponse = await fetchBffAuth(`${API_URL}/auth/login`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: demoEmail, senha: demoPassword }),
    });

    const parsed = await parseUpstreamResponse(backendResponse);
    const data = parsed.payload;

    if (!backendResponse.ok) {
      const response = buildDemoLoginError(backendResponse.status);
      appendLoginCookies(response, backendResponse);
      return response;
    }

    if (
      !parsed.isJson ||
      !data ||
      typeof data !== 'object' ||
      !('access_token' in data) ||
      typeof data.access_token !== 'string'
    ) {
      const response = buildDemoLoginError(502);
      appendLoginCookies(response, backendResponse);
      return response;
    }

    const response = NextResponse.json(sanitizeDemoLoginPayload(data), { status: backendResponse.status });

    appendLoginCookies(response, backendResponse, data.access_token);

    return response;
  } catch (error: any) {
    const status = networkErrorStatus(error);
    return buildDemoLoginError(status);
  }
}
