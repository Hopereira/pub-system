import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL } from '@/lib/bff-config';

// Timeout da Vercel Serverless Function:
//   - 300s no Plano Pro (necessário para backup operations: pg_dump + gzip + hash)
//   - Hobby permite até 60s (backups podem falhar no Hobby)
export const maxDuration = 300;

// Aumentar limite de body para suportar upload de imagem de produto (máx 5MB)
// O default do Next.js é 4MB — insuficiente para imagens próximas ao limite
export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

// Next.js 15 App Router: configurar bodySizeLimit via segment config
export const runtime = 'nodejs';
export const preferredRegion = 'auto';

const API_URL = BACKEND_URL;

/**
 * BFF Proxy genérico para todas as chamadas de API
 * /api/proxy/funcionarios → http://backend/funcionarios
 *
 * Next.js 15: params is now a Promise — must be awaited.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handleProxy(request, path, 'GET');
}

export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handleProxy(request, path, 'POST');
}

export async function PUT(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handleProxy(request, path, 'PUT');
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handleProxy(request, path, 'PATCH');
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handleProxy(request, path, 'DELETE');
}

async function handleProxy(request: NextRequest, pathSegments: string[], method: string) {
  try {
    const path = pathSegments.join('/');
    const queryString = request.url.split('?')[1] || '';
    const targetUrl = `${API_URL}/${path}${queryString ? '?' + queryString : ''}`;
    const isPublicPlansRoute = method === 'GET' && path === 'plans/public';

    // Forward headers
    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => {
      if (key !== 'host' && key !== 'cookie' && !(isPublicPlansRoute && key === 'authorization')) {
        headers[key] = value;
      }
    });

    // Forward cookies + extract access_token as Bearer for backend JWT auth
    // The backend's JWT strategy reads Bearer header (fallback to cookie)
    const cookie = isPublicPlansRoute ? null : request.headers.get('cookie');
    if (cookie) {
      headers['cookie'] = cookie;

      // SECURITY: Só extrai token do cookie se o frontend NÃO enviou Authorization.
      // O frontend envia Authorization header com token do sessionStorage (isolado por aba).
      // Se sobrescrevermos com o cookie, quebramos o isolamento multi-sessão —
      // o cookie é compartilhado entre abas, então o último login vence.
      const existingAuth = request.headers.get('authorization');
      if (!existingAuth) {
        // Extract access_token from httpOnly cookie and forward as Bearer
        // This ensures the backend can authenticate even if cookie-parser fails
        const accessToken = cookie
          .split(';')
          .map((c) => c.trim())
          .find((c) => c.startsWith('access_token='))
          ?.slice('access_token='.length);

        if (accessToken) {
          headers['Authorization'] = `Bearer ${accessToken}`;
        }
      }
    }

    // Get body for non-GET requests
    let body: ArrayBuffer | string | undefined;
    if (method !== 'GET') {
      const contentType = request.headers.get('content-type');
      if (contentType?.includes('application/json')) {
        const rawBody = await request.text();
        if (rawBody.trim() !== '') {
          const jsonBody = JSON.parse(rawBody);
          body = JSON.stringify(jsonBody);
        }
        headers['content-type'] = 'application/json';
      } else if (contentType?.includes('multipart/form-data')) {
        // Passar o body binário intacto — não converter para string (corromperia binários)
        // O content-type com boundary já vem no header original
        body = await request.arrayBuffer();
        // Preservar o content-type original (inclui boundary correto)
        const originalContentType = request.headers.get('content-type');
        if (originalContentType) {
          headers['content-type'] = originalContentType;
        }
      }
    }

    // Rotas de backup envolvem pg_dump + gzip + hash — podem demorar vários minutos.
    // Timeout diferenciado: 290s para backup (abaixo dos 300s do maxDuration) e 55s para o resto.
    const isBackupRoute = path.startsWith('super-admin/backups');
    const fetchTimeoutMs = isPublicPlansRoute ? 10_000 : isBackupRoute ? 290_000 : 55_000;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), fetchTimeoutMs);

    let response: Response;
    try {
      const fetchOptions: RequestInit = {
        method,
        headers,
        body,
        signal: controller.signal,
      };
      if (isPublicPlansRoute) {
        fetchOptions.cache = 'no-store';
      }

      response = await fetch(targetUrl, fetchOptions);
    } finally {
      clearTimeout(timeoutId);
    }

    // Create response
    const responseData = await response.text();
    const nextResponse = new NextResponse(responseData, {
      status: response.status,
      headers: {
        'content-type': response.headers.get('content-type') || 'application/json',
        ...(isPublicPlansRoute ? { 'cache-control': 'no-store, max-age=0' } : {}),
      },
    });

    // Forward Set-Cookie headers
    const setCookieHeaders = response.headers.getSetCookie?.() || [];
    for (const cookie of setCookieHeaders) {
      let rewritten = cookie.replace(/;\s*Domain=[^;]*/gi, '');
      rewritten = rewritten.replace(/;\s*Path=\/auth\b/gi, '; Path=/api/auth');
      nextResponse.headers.append('Set-Cookie', rewritten);
    }

    return nextResponse;
  } catch (error: any) {
    const safePath = pathSegments?.join('/') ?? '?';
    const isPublicPlansRoute = method === 'GET' && safePath === 'plans/public';
    const isTimeout = error?.name === 'AbortError';
    const errorCode = error?.code ?? error?.cause?.code ?? 'unknown';
    const safeMessage = isPublicPlansRoute
      ? 'Não foi possível carregar os planos agora.'
      : isTimeout
      ? 'Proxy timeout ao enviar requisição — o backend não respondeu a tempo'
      : `Proxy error: ${error?.message ?? 'unknown'}`;

    console.error(
      `[BFF Proxy] method=${method} path=${safePath} ` +
      `timeout=${isTimeout} errorCode=${errorCode} error=${error?.message ?? error} ` +
      `cause=${error?.cause?.message ?? error?.cause ?? 'none'}`,
    );

    return NextResponse.json(
      { statusCode: 500, message: safeMessage, timeout: isTimeout, errorCode },
      {
        status: isTimeout ? 504 : 500,
        headers: isPublicPlansRoute ? { 'cache-control': 'no-store, max-age=0' } : undefined,
      },
    );
  }
}
