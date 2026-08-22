import {
  storePublicComandaCapability,
} from './public-comanda-capability';

export type PublicComandaCapabilityBootstrapStatus =
  | 'ABSENT'
  | 'STORED'
  | 'REJECTED'
  | 'STORAGE_FAILED';

export interface PublicComandaCapabilityBootstrapResult {
  status: PublicComandaCapabilityBootstrapStatus;
  expiresAt?: string;
}

interface ParsedCapabilityPayload {
  tenantId: string;
  comandaId: string;
  scope: 'public_comanda';
  iat: number;
  exp: number;
}

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

function isBase64Url(value: string): boolean {
  return value.length > 0 && value.length % 4 !== 1 && BASE64URL_PATTERN.test(value);
}

function decodeBase64UrlJson(value: string): unknown | null {
  if (!isBase64Url(value)) return null;

  try {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
    const decoded = typeof TextDecoder !== 'undefined'
      ? new TextDecoder().decode(bytes)
      : decodeURIComponent(Array.from(bytes, (byte) => `%${byte.toString(16).padStart(2, '0')}`).join(''));
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

function parsePayload(payload: unknown, expectedComandaId: string, nowSeconds: number): ParsedCapabilityPayload | null {
  if (!payload || typeof payload !== 'object') return null;

  const candidate = payload as Partial<ParsedCapabilityPayload>;
  const exp = candidate.exp;
  if (
    typeof candidate.tenantId !== 'string' || candidate.tenantId.trim().length === 0
    || typeof candidate.comandaId !== 'string' || candidate.comandaId !== expectedComandaId
    || candidate.scope !== 'public_comanda'
    || !Number.isSafeInteger(candidate.iat)
    || typeof exp !== 'number'
    || !Number.isSafeInteger(exp)
    || exp <= nowSeconds
  ) {
    return null;
  }

  return candidate as ParsedCapabilityPayload;
}

export function parsePublicComandaCapabilityToken(
  token: string,
  expectedComandaId: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): { expiresAt: string } | null {
  if (typeof token !== 'string' || token.trim().length === 0) return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const payload = parsePayload(decodeBase64UrlJson(parts[0]), expectedComandaId, nowSeconds);
  if (!payload || !isBase64Url(parts[1])) return null;

  const expiresAt = new Date(payload.exp * 1000);
  if (!Number.isFinite(expiresAt.getTime())) return null;

  return { expiresAt: expiresAt.toISOString() };
}

function removeCapabilityFragment(): void {
  const cleanUrl = window.location.pathname + window.location.search;
  window.history.replaceState(window.history.state, '', cleanUrl);
}

export function bootstrapPublicComandaCapabilityFromHash(
  comandaId: string,
): PublicComandaCapabilityBootstrapResult {
  if (typeof window === 'undefined' || !window.location.hash) {
    return { status: 'ABSENT' };
  }

  const params = new URLSearchParams(window.location.hash.slice(1));
  const capValues = params.getAll('cap');
  const hasCapabilityFragment = params.has('cap');

  if (!hasCapabilityFragment) {
    return { status: 'ABSENT' };
  }

  const token = capValues.length === 1 && [...params.keys()].every((key) => key === 'cap')
    ? capValues[0]
    : null;
  const parsed = token ? parsePublicComandaCapabilityToken(token, comandaId) : null;

  if (!parsed || !token) {
    removeCapabilityFragment();
    return { status: 'REJECTED' };
  }

  const stored = storePublicComandaCapability(comandaId, token, parsed.expiresAt);
  removeCapabilityFragment();

  return stored
    ? { status: 'STORED', expiresAt: parsed.expiresAt }
    : { status: 'STORAGE_FAILED', expiresAt: parsed.expiresAt };
}
