import { UnauthorizedException } from '@nestjs/common';
import * as crypto from 'crypto';
import { PublicComandaTokenService } from './public-comanda-token.service';

const TENANT_ID = 'tenant-aaa-111';
const COMANDA_ID = 'comanda-bbb-222';
const OTHER_COMANDA = 'comanda-ccc-333';
const OTHER_TENANT = 'tenant-ddd-444';
const TEST_SECRET = 'test-secret-muito-forte';

function buildService(overrides: Record<string, string> = {}) {
  const configMap = {
    PUBLIC_COMANDA_TOKEN_SECRET: TEST_SECRET,
    PUBLIC_COMANDA_TOKEN_TTL_MINUTES: '720',
    ...overrides,
  };
  const configService = { get: (key: string) => configMap[key] } as any;
  return new PublicComandaTokenService(configService);
}

function signPayload(payload: Record<string, unknown>, secret = TEST_SECRET): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${signature}`;
}

describe('PublicComandaTokenService — boot seguro (produção)', () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it('lança Error fatal em produção sem secret', () => {
    process.env.NODE_ENV = 'production';
    expect(() => buildService({ PUBLIC_COMANDA_TOKEN_SECRET: undefined as any })).toThrow(
      /PUBLIC_COMANDA_TOKEN_SECRET é obrigatório em produção/,
    );
  });

  it('lança Error fatal em produção com secret menor que 32 caracteres', () => {
    process.env.NODE_ENV = 'production';
    expect(() => buildService({ PUBLIC_COMANDA_TOKEN_SECRET: 'fraca' })).toThrow(
      /PUBLIC_COMANDA_TOKEN_SECRET é obrigatório em produção/,
    );
  });

  it('não lança em produção com secret válida (>= 32 chars)', () => {
    process.env.NODE_ENV = 'production';
    expect(() =>
      buildService({ PUBLIC_COMANDA_TOKEN_SECRET: 'secret-forte-com-pelo-menos-32-caracteres-aqui' }),
    ).not.toThrow();
  });

  it('não lança em desenvolvimento sem secret — usa fallback', () => {
    process.env.NODE_ENV = 'development';
    expect(() => buildService({ PUBLIC_COMANDA_TOKEN_SECRET: undefined as any })).not.toThrow();
  });
});

describe('PublicComandaTokenService', () => {
  let svc: PublicComandaTokenService;

  beforeEach(() => {
    svc = buildService();
  });

  it('emite e verifica token válido', () => {
    const token = svc.issue(TENANT_ID, COMANDA_ID);
    const payload = svc.verify(token, COMANDA_ID);
    expect(payload.tenantId).toBe(TENANT_ID);
    expect(payload.comandaId).toBe(COMANDA_ID);
    expect(payload.scope).toBe('public_comanda');
  });

  it('rejeita token ausente', () => {
    expect(() => svc.verify('', COMANDA_ID)).toThrow(UnauthorizedException);
  });

  it('rejeita token com assinatura adulterada', () => {
    const token = svc.issue(TENANT_ID, COMANDA_ID);
    const tampered = token.slice(0, -4) + 'XXXX';
    expect(() => svc.verify(tampered, COMANDA_ID)).toThrow(UnauthorizedException);
  });

  it('rejeita assinatura com comprimento diferente sem vazar RangeError', () => {
    const token = svc.issue(TENANT_ID, COMANDA_ID);
    const [payload] = token.split('.');

    expect(() => svc.verify(`${payload}.short`, COMANDA_ID)).toThrow(UnauthorizedException);
  });

  it('rejeita payload JSON inválido mesmo com assinatura válida', () => {
    const payloadB64 = Buffer.from('not-json').toString('base64url');
    const signature = crypto.createHmac('sha256', TEST_SECRET).update(payloadB64).digest('base64url');

    expect(() => svc.verify(`${payloadB64}.${signature}`, COMANDA_ID)).toThrow(UnauthorizedException);
  });

  it('rejeita payload com base64url inválido', () => {
    expect(() => svc.verify('%%%.' + 'a'.repeat(43), COMANDA_ID)).toThrow(UnauthorizedException);
  });

  it('rejeita payload sem tenantId', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signPayload({
      comandaId: COMANDA_ID,
      scope: 'public_comanda',
      iat: now,
      exp: now + 720 * 60,
    });

    expect(() => svc.verify(token, COMANDA_ID)).toThrow(UnauthorizedException);
  });

  it('rejeita escopo diferente', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signPayload({
      tenantId: TENANT_ID,
      comandaId: COMANDA_ID,
      scope: 'jwt',
      iat: now,
      exp: now + 720 * 60,
    });

    expect(() => svc.verify(token, COMANDA_ID)).toThrow(UnauthorizedException);
  });

  it('rejeita token expirado', () => {
    const svcExpired = buildService({ PUBLIC_COMANDA_TOKEN_TTL_MINUTES: '-1' });
    const token = svcExpired.issue(TENANT_ID, COMANDA_ID);
    expect(() => svcExpired.verify(token, COMANDA_ID)).toThrow(UnauthorizedException);
  });

  it('rejeita token de outra comanda', () => {
    const token = svc.issue(TENANT_ID, COMANDA_ID);
    expect(() => svc.verify(token, OTHER_COMANDA)).toThrow(UnauthorizedException);
  });

  it('rejeita token com secret diferente', () => {
    const other = buildService({ PUBLIC_COMANDA_TOKEN_SECRET: 'outro-secret' });
    const token = other.issue(TENANT_ID, COMANDA_ID);
    expect(() => svc.verify(token, COMANDA_ID)).toThrow(UnauthorizedException);
  });

  it('payload contém tenantId correto', () => {
    const token = svc.issue(OTHER_TENANT, COMANDA_ID);
    const payload = svc.verify(token, COMANDA_ID);
    expect(payload.tenantId).toBe(OTHER_TENANT);
  });

  it('rejeita formato sem ponto separador', () => {
    expect(() => svc.verify('tokenSemPonto', COMANDA_ID)).toThrow(UnauthorizedException);
  });

  it('token expira respeitando TTL configurado', () => {
    const svc5min = buildService({ PUBLIC_COMANDA_TOKEN_TTL_MINUTES: '5' });
    const token = svc5min.issue(TENANT_ID, COMANDA_ID);
    const payload = svc5min.verify(token, COMANDA_ID);
    const now = Math.floor(Date.now() / 1000);
    expect(payload.exp).toBeGreaterThan(now);
    expect(payload.exp).toBeLessThanOrEqual(now + 5 * 60 + 2);
  });

  it('deriva expiresAt ISO 8601 a partir do exp real do payload', () => {
    const payload = svc.verify(svc.issue(TENANT_ID, COMANDA_ID), COMANDA_ID);

    expect(svc.getExpiresAt(payload)).toBe(new Date(payload.exp * 1000).toISOString());
  });
});
