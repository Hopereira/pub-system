const INFRASTRUCTURE_STATUSES = new Set([502, 503, 504, 522, 523]);
export const BFF_AUTH_TIMEOUT_MS = 15_000;

export async function fetchBffAuth(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), BFF_AUTH_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

export interface ParsedUpstreamResponse {
  contentType: string;
  payload: unknown;
  isJson: boolean;
  isNoContent: boolean;
  isEmptyBody: boolean;
  upstreamRequestId: string | null;
}

export function infrastructureMessage(status: number): string {
  if (INFRASTRUCTURE_STATUSES.has(status)) {
    return 'O servidor está temporariamente indisponível. Tente novamente em alguns instantes.';
  }

  return 'O servidor retornou uma resposta inválida. Tente novamente em alguns instantes.';
}

/**
 * Consumes an upstream response once and turns non-JSON error documents (for
 * example Cloudflare/Nginx HTML) into a safe JSON envelope.  It intentionally
 * never includes the upstream body in an error response.
 */
export async function parseUpstreamResponse(response: Response): Promise<ParsedUpstreamResponse> {
  const contentType = response.headers.get('content-type') ?? '';
  const rawBody = await response.text();
  const upstreamRequestId = response.headers.get('x-request-id') ?? response.headers.get('cf-ray');
  const isJson = contentType.toLowerCase().includes('application/json');

  if (isJson && rawBody.trim()) {
    try {
      return { contentType, payload: JSON.parse(rawBody), isJson: true, isNoContent: false, isEmptyBody: false, upstreamRequestId };
    } catch {
      return {
        contentType,
        isJson: true,
        isNoContent: false,
        isEmptyBody: false,
        upstreamRequestId,
        payload: { statusCode: response.status, message: infrastructureMessage(response.status) },
      };
    }
  }

  if (response.status === 204) {
    return { contentType, payload: null, isJson: false, isNoContent: true, isEmptyBody: true, upstreamRequestId };
  }
  if (response.ok && rawBody) {
    return { contentType, payload: rawBody, isJson: false, isNoContent: false, isEmptyBody: false, upstreamRequestId };
  }
  if (response.ok) {
    return { contentType, payload: null, isJson: false, isNoContent: false, isEmptyBody: true, upstreamRequestId };
  }

  return {
    contentType,
    isJson: false,
    isNoContent: false,
    isEmptyBody: false,
    upstreamRequestId,
    payload: { statusCode: response.status, message: infrastructureMessage(response.status) },
  };
}

export function networkErrorStatus(error: unknown): 503 | 504 {
  return (error as { name?: string })?.name === 'AbortError' ? 504 : 503;
}
