import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL } from '@/lib/bff-config';
import { fetchBffAuth, networkErrorStatus, parseUpstreamResponse } from '@/lib/bff-upstream-response';

const API_URL = BACKEND_URL;

/**
 * BFF Proxy for POST /auth/refresh
 * 
 * Bypasses CORS/Cloudflare issues by proxying the refresh request server-side.
 * Sends httpOnly cookies (refresh_token) to backend and forwards new tokens.
 */
export async function POST(request: NextRequest) {
  try {
    // Get cookies from the browser request
    const cookieHeader = request.headers.get('cookie') || '';

    const backendResponse = await fetchBffAuth(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': cookieHeader,
      },
      body: JSON.stringify({}),
    });

    const parsed = await parseUpstreamResponse(backendResponse);
    const data = parsed.payload;

    // Create response with the same status
    const response = parsed.isNoContent || parsed.isEmptyBody
      ? new NextResponse(null, { status: backendResponse.status })
      : NextResponse.json(data, { status: backendResponse.status });

    // Forward Set-Cookie headers from backend to browser.
    // IMPORTANTE: NÃO adicionar Domain=.pubsystem.com.br — isso causaria
    // compartilhamento do cookie entre todos os subdomínios (*.pubsystem.com.br).
    // O browser escopa automaticamente para o host atual.
    const setCookieHeaders = backendResponse.headers.getSetCookie?.() || [];
    for (const cookie of setCookieHeaders) {
      // Remove qualquer Domain existente
      let rewritten = cookie.replace(/;\s*Domain=[^;]*/gi, '');
      // Rewrite Path=/auth to Path=/api/auth for refresh_token
      rewritten = rewritten.replace(/;\s*Path=\/auth\b/gi, '; Path=/api/auth');
      response.headers.append('Set-Cookie', rewritten);
    }

    // SECURITY: Ensure access_token is set as httpOnly cookie for middleware
    if (parsed.isJson && typeof data === 'object' && data && 'access_token' in data &&
      typeof data.access_token === 'string' && !setCookieHeaders.some(c => c.includes('access_token'))) {
      // Sem Domain — isola o cookie ao subdomínio atual
      response.headers.append('Set-Cookie', `access_token=${data.access_token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=3600`);
    }

    return response;
  } catch (error: any) {
    const status = networkErrorStatus(error);
    return NextResponse.json(
      { statusCode: status, message: 'Não foi possível conectar ao servidor agora. Tente novamente em alguns instantes.' },
      { status },
    );
  }
}
