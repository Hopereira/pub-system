import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import { PublicComandaTokenService } from './public-comanda-token.service';

const TENANT_ID = 'tenant-aaa-111';
const COMANDA_ID = 'comanda-bbb-222';
const OTHER_COMANDA = 'comanda-ccc-333';
const OTHER_TENANT = 'tenant-ddd-444';

function buildService(overrides: Record<string, string> = {}) {
  const configMap = {
    PUBLIC_COMANDA_TOKEN_SECRET: 'test-secret-muito-forte',
    PUBLIC_COMANDA_TOKEN_TTL_MINUTES: '720',
    ...overrides,
  };
  const configService = { get: (key: string) => configMap[key] } as any;
  return new PublicComandaTokenService(configService);
}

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
});
