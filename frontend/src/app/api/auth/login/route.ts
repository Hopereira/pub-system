import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL } from '@/lib/bff-config';
import { fetchBffAuth, networkErrorStatus, parseUpstreamResponse } from '@/lib/bff-upstream-response';

const API_URL = BACKEND_URL;

/**
 * BFF Proxy for POST /auth/login
 * 
 * Bypasses CORS/Cloudflare issues by proxying the login request server-side.
 * The browser calls this same-origin route, and the Vercel server calls the backend directly.
 * Set-Cookie headers from the backend are forwarded to the browser.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Forward relevant headers from the original request
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    const tenantSlug = request.headers.get('x-tenant-slug');
    if (tenantSlug) {
      headers['x-tenant-slug'] = tenantSlug;
    }

    const tenantId = request.headers.get('x-tenant-id');
    if (tenantId) {
      headers['x-tenant-id'] = tenantId;
    }

    // Forward client IP
    const forwardedFor = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip');
    if (forwardedFor) {
      headers['x-forwarded-for'] = forwardedFor;
    }

    // Forward user-agent
    const userAgent = request.headers.get('user-agent');
    if (userAgent) {
      headers['user-agent'] = userAgent;
    }

    const backendResponse = await fetchBffAuth(`${API_URL}/auth/login`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    const parsed = await parseUpstreamResponse(backendResponse);
    const data = parsed.payload;

    // Create response with the same status
    const response = parsed.isNoContent || parsed.isEmptyBody
      ? new NextResponse(null, { status: backendResponse.status })
      : NextResponse.json(data, { status: backendResponse.status });

    // Forward Set-Cookie headers from backend to browser.
    // IMPORTANTE: NÃO adicionar Domain=.pubsystem.com.br — isso causaria
    // compartilhamento do cookie entre todos os subdomínios (*.pubsystem.com.br),
    // fazendo com que login em qualquer tenant sobrescreva o token das outras abas.
    // O browser escopa o cookie automaticamente para o host atual (subdomínio correto).
    const setCookieHeaders = backendResponse.headers.getSetCookie?.() || [];
    for (const cookie of setCookieHeaders) {
      // Remove qualquer Domain existente (backend seta Domain errado para nossa arquitetura)
      let rewritten = cookie.replace(/;\s*Domain=[^;]*/gi, '');
      // Rewrite Path=/auth to Path=/api/auth for refresh_token
      rewritten = rewritten.replace(/;\s*Path=\/auth\b/gi, '; Path=/api/auth');
      response.headers.append('Set-Cookie', rewritten);
    }

    // SECURITY: Ensure access_token is set as httpOnly cookie for middleware
    // This is needed for the Edge middleware to validate the session
    if (parsed.isJson && typeof data === 'object' && data && 'access_token' in data &&
      typeof data.access_token === 'string' && !setCookieHeaders.some(c => c.includes('access_token'))) {
      // Backend didn't set the cookie, set it manually — sem Domain para isolar por subdomínio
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
