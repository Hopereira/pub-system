import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PublicComandaTokenService } from './public-comanda-token.service';
import {
  PUBLIC_COMANDA_ACCESS_METADATA_KEY,
  PUBLIC_COMANDA_SCOPE,
  PUBLIC_COMANDA_TOKEN_HEADER_LOWER,
} from './public-comanda.constants';
import {
  isValidPublicComandaAccessOptions,
  PublicComandaAccessOptions,
} from './public-comanda.decorator';
import { PublicComandaRequest } from './public-comanda.types';

@Injectable()
export class PublicComandaGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: PublicComandaTokenService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<PublicComandaAccessOptions>(
      PUBLIC_COMANDA_ACCESS_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!isValidPublicComandaAccessOptions(options)) {
      throw new UnauthorizedException('Acesso público de comanda não configurado');
    }

    const request = context.switchToHttp().getRequest<PublicComandaRequest>();
    const token = request?.headers?.[PUBLIC_COMANDA_TOKEN_HEADER_LOWER];
    const expectedComandaId = this.getExpectedComandaId(request, options);

    if (typeof token !== 'string' || token.length === 0 || !expectedComandaId) {
      throw new UnauthorizedException('Credencial pública de comanda inválida');
    }

    let payload;
    try {
      payload = this.tokenService.verify(token, expectedComandaId);
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      throw new UnauthorizedException('Credencial pública de comanda inválida');
    }

    if (
      payload.scope !== PUBLIC_COMANDA_SCOPE ||
      payload.comandaId !== expectedComandaId ||
      typeof payload.tenantId !== 'string' ||
      payload.tenantId.length === 0
    ) {
      throw new UnauthorizedException('Credencial pública de comanda inválida');
    }

    request.publicComandaAccess = {
      tenantId: payload.tenantId,
      comandaId: payload.comandaId,
      scope: payload.scope,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
    };

    return true;
  }

  private getExpectedComandaId(
    request: PublicComandaRequest,
    options: PublicComandaAccessOptions,
  ): string | undefined {
    const source = options.comandaIdFrom === 'param' ? request?.params : request?.body;
    const value = source?.[options.key];

    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }
}
