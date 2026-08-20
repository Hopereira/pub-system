import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PublicComandaGuard } from './public-comanda.guard';
import { PublicComandaTokenService } from './public-comanda-token.service';
import { PUBLIC_COMANDA_ACCESS_METADATA_KEY } from './public-comanda.constants';
import { PublicComandaAccessOptions } from './public-comanda.decorator';
import { PublicComandaRequest } from './public-comanda.types';

const TENANT_ID = 'tenant-aaa-111';
const COMANDA_ID = 'comanda-bbb-222';
const OTHER_COMANDA = 'comanda-ccc-333';

const validPayload = {
  tenantId: TENANT_ID,
  comandaId: COMANDA_ID,
  scope: 'public_comanda' as const,
  iat: 1_700_000_000,
  exp: 1_900_000_000,
};

function buildExecutionContext(
  request: PublicComandaRequest,
  options?: PublicComandaAccessOptions,
): { context: ExecutionContext; reflector: Reflector } {
  const reflector = {
    getAllAndOverride: jest.fn().mockImplementation((key: string) => {
      expect(key).toBe(PUBLIC_COMANDA_ACCESS_METADATA_KEY);
      return options;
    }),
  } as unknown as Reflector;
  const handler = () => undefined;
  const controller = class TestController {};
  const context = {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;

  return { context, reflector };
}

describe('PublicComandaGuard', () => {
  const tokenService = {
    verify: jest.fn(),
  } as unknown as PublicComandaTokenService;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('falha fechado quando o header está ausente', () => {
    const request = { headers: {}, params: { id: COMANDA_ID } } as PublicComandaRequest;
    const { context, reflector } = buildExecutionContext(request, {
      comandaIdFrom: 'param',
      key: 'id',
    });
    const guard = new PublicComandaGuard(reflector, tokenService);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
    expect(tokenService.verify).not.toHaveBeenCalled();
  });

  it('permite token válido com binding explícito de parâmetro', () => {
    const request = {
      headers: { 'x-public-comanda-token': 'signed-token' },
      params: { id: COMANDA_ID },
    } as PublicComandaRequest;
    const { context, reflector } = buildExecutionContext(request, {
      comandaIdFrom: 'param',
      key: 'id',
    });
    (tokenService.verify as jest.Mock).mockReturnValue(validPayload);
    const guard = new PublicComandaGuard(reflector, tokenService);

    expect(guard.canActivate(context)).toBe(true);
    expect(tokenService.verify).toHaveBeenCalledWith('signed-token', COMANDA_ID);
    expect(request.publicComandaAccess).toEqual({
      tenantId: TENANT_ID,
      comandaId: COMANDA_ID,
      scope: 'public_comanda',
      issuedAt: validPayload.iat,
      expiresAt: validPayload.exp,
    });
  });

  it('falha quando token e parâmetro apontam para comandas diferentes', () => {
    const request = {
      headers: { 'x-public-comanda-token': 'signed-token' },
      params: { id: OTHER_COMANDA },
    } as PublicComandaRequest;
    const { context, reflector } = buildExecutionContext(request, {
      comandaIdFrom: 'param',
      key: 'id',
    });
    (tokenService.verify as jest.Mock).mockImplementation(() => {
      throw new UnauthorizedException();
    });
    const guard = new PublicComandaGuard(reflector, tokenService);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
    expect(tokenService.verify).toHaveBeenCalledWith('signed-token', OTHER_COMANDA);
  });

  it('usa binding explícito no body', () => {
    const request = {
      headers: { 'x-public-comanda-token': 'signed-token' },
      body: { comandaId: COMANDA_ID },
    } as PublicComandaRequest;
    const { context, reflector } = buildExecutionContext(request, {
      comandaIdFrom: 'body',
      key: 'comandaId',
    });
    (tokenService.verify as jest.Mock).mockReturnValue(validPayload);
    const guard = new PublicComandaGuard(reflector, tokenService);

    expect(guard.canActivate(context)).toBe(true);
    expect(tokenService.verify).toHaveBeenCalledWith('signed-token', COMANDA_ID);
  });

  it('falha quando binding do body não existe ou está errado', () => {
    const request = {
      headers: { 'x-public-comanda-token': 'signed-token' },
      body: { id: COMANDA_ID },
    } as PublicComandaRequest;
    const { context, reflector } = buildExecutionContext(request, {
      comandaIdFrom: 'body',
      key: 'comandaId',
    });
    const guard = new PublicComandaGuard(reflector, tokenService);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
    expect(tokenService.verify).not.toHaveBeenCalled();
  });

  it('falha fechado sem metadata de binding', () => {
    const request = {
      headers: { 'x-public-comanda-token': 'signed-token' },
      params: { id: COMANDA_ID },
      body: { comandaId: COMANDA_ID },
    } as PublicComandaRequest;
    const { context, reflector } = buildExecutionContext(request);
    const guard = new PublicComandaGuard(reflector, tokenService);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
    expect(tokenService.verify).not.toHaveBeenCalled();
  });

  it('usa tenantId do token mesmo com X-Tenant-ID diferente', () => {
    const request = {
      headers: {
        'x-public-comanda-token': 'signed-token',
        'x-tenant-id': 'tenant-attacker-controlled',
      },
      params: { id: COMANDA_ID },
    } as PublicComandaRequest;
    const { context, reflector } = buildExecutionContext(request, {
      comandaIdFrom: 'param',
      key: 'id',
    });
    (tokenService.verify as jest.Mock).mockReturnValue(validPayload);
    const guard = new PublicComandaGuard(reflector, tokenService);

    guard.canActivate(context);

    expect(request.publicComandaAccess?.tenantId).toBe(TENANT_ID);
  });
});
