import { NextRequest, NextResponse } from 'next/server';

// HARDCODE: URL do backend em produção
const API_URL = 'http://134.65.248.235:3000';

/**
 * BFF Proxy for POST /auth/logout
 * 
 * Bypasses CORS/Cloudflare issues by proxying the logout request server-side.
 */
export async function POST(request: NextRequest) {
  try {
    // Get cookies and auth header from the browser request
    const cookieHeader = request.headers.get('cookie') || '';
    const authHeader = request.headers.get('authorization') || '';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    
    if (cookieHeader) {
      headers['Cookie'] = cookieHeader;
    }
    
    if (authHeader) {
      headers['Authorization'] = authHeader;
    }

    const backendResponse = await fetch(`${API_URL}/auth/logout`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });

    // Create response with the same status
    const response = NextResponse.json(
      { message: 'Logout realizado' },
      { status: backendResponse.status }
    );

    // Forward Set-Cookie headers (clear cookies)
    const setCookieHeaders = backendResponse.headers.getSetCookie?.() || [];
    for (const cookie of setCookieHeaders) {
      let rewritten = cookie.replace(/;\s*Domain=[^;]*/gi, '; Domain=.pubsystem.com.br');
      rewritten = rewritten.replace(/;\s*Path=\/auth\b/gi, '; Path=/api/auth');
      response.headers.append('Set-Cookie', rewritten);
    }

    // Limpar cookies com Domain (cookies antigos setados com Domain=.pubsystem.com.br)
    response.headers.append('Set-Cookie', 'access_token=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0; Domain=.pubsystem.com.br');
    response.headers.append('Set-Cookie', 'refresh_token=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0; Domain=.pubsystem.com.br');
    // Limpar cookies sem Domain (cookies novos scoped por subdomínio)
    response.headers.append('Set-Cookie', 'access_token=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
    response.headers.append('Set-Cookie', 'refresh_token=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0');

    return response;
  } catch (error: any) {
    console.error('[BFF /api/auth/logout] Proxy error:', error);
    // Still return success to client even if backend fails
    const response = NextResponse.json({ message: 'Logout realizado' });
    response.headers.append('Set-Cookie', 'access_token=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0; Domain=.pubsystem.com.br');
    response.headers.append('Set-Cookie', 'refresh_token=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0; Domain=.pubsystem.com.br');
    response.headers.append('Set-Cookie', 'access_token=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
    response.headers.append('Set-Cookie', 'refresh_token=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0');
    return response;
  }
}
