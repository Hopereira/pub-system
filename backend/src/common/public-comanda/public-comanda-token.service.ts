import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { PUBLIC_COMANDA_SCOPE } from './public-comanda.constants';

export interface PublicComandaTokenPayload {
  tenantId: string;
  comandaId: string;
  scope: 'public_comanda';
  iat: number;
  exp: number;
}

const DEFAULT_TTL_MINUTES = 720;

/**
 * PublicComandaTokenService
 *
 * Emite e valida tokens HMAC-SHA256 para acesso público às rooms de WebSocket
 * de uma comanda específica. Separado do JWT de usuário para evitar confusão
 * de escopos — este token nunca concede acesso administrativo.
 *
 * Env:
 *   PUBLIC_COMANDA_TOKEN_SECRET  — secret HMAC (obrigatório em produção)
 *   PUBLIC_COMANDA_TOKEN_TTL_MINUTES — TTL em minutos (default: 720 = 12h)
 */
@Injectable()
export class PublicComandaTokenService {
  private readonly logger = new Logger(PublicComandaTokenService.name);
  private readonly secret: string;
  private readonly ttlMinutes: number;

  constructor(private readonly config: ConfigService) {
    const rawSecret = this.config.get<string>('PUBLIC_COMANDA_TOKEN_SECRET');
    const isProduction = process.env.NODE_ENV === 'production';

    if (isProduction && (!rawSecret || rawSecret.length < 32)) {
      throw new Error(
        'FATAL: PUBLIC_COMANDA_TOKEN_SECRET é obrigatório em produção e deve ter no mínimo 32 caracteres.',
      );
    }

    this.secret = rawSecret || 'pub_comanda_insecure_dev_secret_change_in_prod';

    if (!isProduction && !rawSecret) {
      this.logger.warn(
        'PUBLIC_COMANDA_TOKEN_SECRET não configurado — usando fallback de desenvolvimento. NUNCA use em produção.',
      );
    }

    this.ttlMinutes =
      parseInt(
        this.config.get<string>('PUBLIC_COMANDA_TOKEN_TTL_MINUTES') || String(DEFAULT_TTL_MINUTES),
        10,
      ) || DEFAULT_TTL_MINUTES;
  }

  /**
   * Gera token público para uma comanda.
   * Formato: base64url(payload).base64url(hmac)
   */
  issue(tenantId: string, comandaId: string): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: PublicComandaTokenPayload = {
      tenantId,
      comandaId,
      scope: PUBLIC_COMANDA_SCOPE,
      iat: now,
      exp: now + this.ttlMinutes * 60,
    };

    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = this.sign(payloadB64);
    return `${payloadB64}.${sig}`;
  }

  /**
   * Valida e decodifica o token.
   * Lança UnauthorizedException se inválido, expirado ou escopo errado.
   */
  verify(token: string, expectedComandaId: string): PublicComandaTokenPayload {
    if (!token || typeof token !== 'string') {
      throw new UnauthorizedException('Token de comanda ausente');
    }

    const parts = token.split('.');
    if (parts.length !== 2) {
      throw new UnauthorizedException('Formato de token inválido');
    }

    const [payloadB64, receivedSig] = parts;

    if (
      !payloadB64 ||
      !receivedSig ||
      !/^[A-Za-z0-9_-]+$/.test(payloadB64) ||
      !/^[A-Za-z0-9_-]+$/.test(receivedSig)
    ) {
      throw new UnauthorizedException('Formato de token inválido');
    }

    const expectedSig = this.sign(payloadB64);
    const receivedSignatureBuffer = Buffer.from(receivedSig);
    const expectedSignatureBuffer = Buffer.from(expectedSig);
    if (
      receivedSignatureBuffer.length !== expectedSignatureBuffer.length ||
      !crypto.timingSafeEqual(receivedSignatureBuffer, expectedSignatureBuffer)
    ) {
      throw new UnauthorizedException('Assinatura do token inválida');
    }

    let payload: PublicComandaTokenPayload;
    try {
      payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
      throw new UnauthorizedException('Token malformado');
    }

    if (
      !payload ||
      typeof payload !== 'object' ||
      typeof payload.tenantId !== 'string' ||
      payload.tenantId.length === 0 ||
      typeof payload.comandaId !== 'string' ||
      payload.comandaId.length === 0 ||
      payload.scope !== PUBLIC_COMANDA_SCOPE ||
      !Number.isSafeInteger(payload.iat) ||
      !Number.isSafeInteger(payload.exp)
    ) {
      throw new UnauthorizedException('Token malformado');
    }

    const now = Math.floor(Date.now() / 1000);
    if (payload.exp <= now) {
      throw new UnauthorizedException('Token de comanda expirado');
    }

    if (payload.comandaId !== expectedComandaId) {
      throw new UnauthorizedException('Token não pertence a esta comanda');
    }

    return payload;
  }

  /**
   * Returns the expiry from the verified payload without recomputing the TTL.
   */
  getExpiresAt(payload: Pick<PublicComandaTokenPayload, 'exp'>): string {
    if (!Number.isSafeInteger(payload.exp) || payload.exp <= 0) {
      throw new Error('Payload de capability com exp inválido');
    }

    const expiresAt = new Date(payload.exp * 1000);
    if (Number.isNaN(expiresAt.getTime())) {
      throw new Error('Payload de capability com exp inválido');
    }

    return expiresAt.toISOString();
  }

  private sign(data: string): string {
    return crypto.createHmac('sha256', this.secret).update(data).digest('base64url');
  }
}
