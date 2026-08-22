/**
 * Captura segura de contexto de tela para tickets de suporte.
 *
 * NUNCA captura: cookies, Authorization, JWT, senha, localStorage completo,
 * sessionStorage completo, dados de formulário, headers HTTP.
 *
 * Captura apenas: URL, pathname, userAgent, browser básico, OS, timestamp, resolução.
 */

export interface SupportContext {
  url: string;
  pathname: string;
  userAgent: string;
  browser: string;
  os: string;
  capturedAt: string;
  screenWidth: number;
  screenHeight: number;
}

function detectBrowser(ua: string): string {
  if (/Edg\//.test(ua)) return 'Edge';
  if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) return 'Chrome';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Safari\//.test(ua) && !/Chrome/.test(ua)) return 'Safari';
  if (/OPR\/|Opera\//.test(ua)) return 'Opera';
  return 'Unknown';
}

function detectOs(ua: string): string {
  if (/Windows NT/.test(ua)) return 'Windows';
  if (/Mac OS X/.test(ua)) return 'macOS';
  if (/Linux/.test(ua) && !/Android/.test(ua)) return 'Linux';
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  return 'Unknown';
}

export function captureSupportContext(): SupportContext {
  if (typeof window === 'undefined') {
    return {
      url: '',
      pathname: '',
      userAgent: '',
      browser: 'Unknown',
      os: 'Unknown',
      capturedAt: new Date().toISOString(),
      screenWidth: 0,
      screenHeight: 0,
    };
  }

  const ua = navigator.userAgent ?? '';

  const safeUrl = (() => {
    try {
      const url = new URL(window.location.href);
      url.hash = '';
      return url.toString();
    } catch {
      return window.location.href.split('#', 1)[0];
    }
  })();

  return {
    url: safeUrl.substring(0, 2048),
    pathname: window.location.pathname.substring(0, 512),
    userAgent: ua.substring(0, 512),
    browser: detectBrowser(ua),
    os: detectOs(ua),
    capturedAt: new Date().toISOString(),
    screenWidth: window.screen?.width ?? 0,
    screenHeight: window.screen?.height ?? 0,
  };
}
