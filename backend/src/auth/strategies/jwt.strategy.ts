import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { isUUID } from 'class-validator';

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
  constructor(private readonly configService: ConfigService) {
    super({
      jwtFromRequest: extractJwtFromBearerOrCookie,
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: any) {
    const subject = payload?.sub;
    if (
      typeof subject !== 'string' ||
      !isUUID(subject, 'all') ||
      (payload.id !== undefined && payload.id !== subject)
    ) {
      throw new UnauthorizedException('Token inválido: identificador do usuário ausente ou inválido');
    }

    // SUPER_ADMIN não pertence a nenhum tenant (tenantId pode ser null)
    if (!payload.tenantId && payload.cargo !== 'SUPER_ADMIN') {
      throw new UnauthorizedException('Token inválido: tenantId ausente');
    }
    return {
      id: subject,
      sub: subject,
      email: payload.email,
      cargo: payload.cargo,
      nome: payload.nome,
      tenantId: payload.tenantId || null,
      ambienteId: payload.ambienteId,
    };
  }
}
