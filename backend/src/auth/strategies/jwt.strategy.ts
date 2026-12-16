import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { RefreshTokenService } from '../refresh-token.service';

/**
 * Extrai JWT do Bearer header com fallback para cookie httpOnly.
 * Prioridade: Bearer > Cookie.
 * 
 * Rationale: O Bearer header vem do sessionStorage do frontend (isolado por aba).
 * O cookie é compartilhado entre abas do mesmo domínio — se priorizarmos o cookie,
 * o último login (ex: cozinheiro) sobrescreve a sessão do admin em outra aba.
 * Bearer header = identidade desta aba | Cookie = identidade do último login global.
 */
function extractJwtFromBearerOrCookie(req: Request): string | null {
  // 1. Tentar Bearer header primeiro (sessionStorage isolado por aba)
  const bearerToken = ExtractJwt.fromAuthHeaderAsBearerToken()(req);
  if (bearerToken) {
    return bearerToken;
  }

  // 2. Fallback: cookie httpOnly (para requisições que não enviam header)
  return req?.cookies?.['access_token'] || null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly configService: ConfigService,
    private readonly refreshTokenService: RefreshTokenService,
  ) {
    super({
      jwtFromRequest: extractJwtFromBearerOrCookie,
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: any) {
    if (
      typeof payload?.sub !== 'string' ||
      typeof payload?.sid !== 'string' ||
      payload.sid.length === 0 ||
      payload.tenantId === undefined
    ) {
      throw new UnauthorizedException('Token sem sessão válida');
    }

    // SUPER_ADMIN não pertence a nenhum tenant (tenantId pode ser null)
    if (!payload.tenantId && payload.cargo !== 'SUPER_ADMIN') {
      throw new UnauthorizedException('Token inválido: tenantId ausente');
    }

    const activeSession = await this.refreshTokenService.isActiveAccessSession(
      payload.sid,
      payload.sub,
      payload.tenantId,
    );
    if (!activeSession) {
      throw new UnauthorizedException('Sessão expirada ou revogada');
    }

    return {
      id: payload.sub,
      sub: payload.sub,
      sid: payload.sid,
      email: payload.email,
      cargo: payload.cargo,
      nome: payload.nome,
      tenantId: payload.tenantId || null,
      ambienteId: payload.ambienteId,
    };
  }
}
