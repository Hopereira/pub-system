import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import type { RefreshTokenService } from '../../../auth/refresh-token.service';
import {
  completeSocketSessionAuthorization,
  getSocketAccessToken,
} from '../../../auth/socket-session-auth';
import { socketSessionRoom } from '../../../auth/socket-session-registry';

/**
 * BaseTenantGateway - Gateway base com isolamento por tenant
 * 
 * Garante que eventos WebSocket sejam enviados apenas para clientes
 * do mesmo tenant, evitando vazamento de dados entre bares.
 * 
 * Fluxo:
 * 1. Cliente conecta e envia JWT no handshake
 * 2. Gateway extrai tenant_id do JWT
 * 3. Cliente é adicionado ao room "tenant_{tenant_id}"
 * 4. Eventos são emitidos apenas para o room do tenant
 */
export abstract class BaseTenantGateway {
  private static readonly postConnectAuthorizationBySocket =
    new WeakMap<Socket, Promise<string | null>>();

  protected abstract readonly logger: Logger;
  protected abstract server: Server;
  protected jwtService: JwtService;

  // WebSocket metrics
  private static _totalConnections = 0;
  private static _activeConnections = 0;
  private static _authFailures = 0;
  private static _totalEvents = 0;

  static getMetrics() {
    return {
      totalConnections: BaseTenantGateway._totalConnections,
      activeConnections: BaseTenantGateway._activeConnections,
      authFailures: BaseTenantGateway._authFailures,
      totalEvents: BaseTenantGateway._totalEvents,
    };
  }

  static resetMetrics() {
    BaseTenantGateway._totalConnections = 0;
    BaseTenantGateway._authFailures = 0;
    BaseTenantGateway._totalEvents = 0;
  }

  /**
   * Extrai tenant_id do handshake do cliente
   */
  protected extractTenantId(client: Socket): string | null {
    try {
      // SECURITY: Only accept tenantId from verified JWT token
      // Query params and headers are NOT trusted (attacker can spoof)
      const token = client.handshake.auth?.token || 
                    client.handshake.headers?.authorization?.replace('Bearer ', '');
      
      if (token && this.jwtService) {
        const payload = this.jwtService.verify(token) as any;
        return payload?.tenantId || null;
      }

      return null;
    } catch (error) {
      BaseTenantGateway._authFailures++;
      this.logger.warn(`Erro ao extrair tenant_id do JWT: ${error.message}`);
      return null;
    }
  }

  /**
   * Adiciona cliente ao room do tenant
   * Deve ser chamado no handleConnection
   */
  protected joinTenantRoom(client: Socket): string | null {
    const tenantId = this.extractTenantId(client);

    if (tenantId) {
      const roomName = `tenant_${tenantId}`;
      client.join(roomName);
      this.recordTenantConnection(client, tenantId);
      return tenantId;
    } else {
      // Clientes públicos (sem JWT) são permitidos mas sem room de tenant.
      // Eles podem entrar em rooms de comanda específicos via join_comanda.
      this.recordTenantConnection(client, null);
      return null;
    }
  }

  protected recordTenantConnection(client: Socket, tenantId: string | null): void {
    BaseTenantGateway._totalConnections++;
    BaseTenantGateway._activeConnections++;
    client.data.tenantId = tenantId;
    client.data.tenantConnectionCounted = true;

    if (tenantId) {
      this.logger.log(`🏢 Cliente ${client.id} entrou no room: tenant_${tenantId}`);
    } else {
      this.logger.log(`👤 Cliente público ${client.id} conectado sem tenant (acesso público permitido)`);
    }
  }

  /**
   * Join the JWT tenant room only after the shared Socket.IO middleware has
   * confirmed that the access token's persisted sid is still active.
   */
  protected async joinAuthenticatedTenantRoom(
    client: Socket,
    refreshTokenService: Pick<RefreshTokenService, 'isActiveAccessSession'>,
  ): Promise<string | null> {
    const existingAuthorization = BaseTenantGateway.postConnectAuthorizationBySocket.get(client);
    if (existingAuthorization) return existingAuthorization;

    const authorization = this.joinAuthenticatedTenantRoomOnce(client, refreshTokenService);
    BaseTenantGateway.postConnectAuthorizationBySocket.set(client, authorization);
    return authorization;
  }

  private async joinAuthenticatedTenantRoomOnce(
    client: Socket,
    refreshTokenService: Pick<RefreshTokenService, 'isActiveAccessSession'>,
  ): Promise<string | null> {
    const token = getSocketAccessToken(client);
    if (token === undefined) return this.joinTenantRoom(client);

    const sessionId = client.data.authenticatedSessionId;
    const funcionarioId = client.data.authenticatedUserId;
    const authenticatedTenantId = client.data.authenticatedTenantId;
    const expiresAt = client.data.sessionExpiresAt;
    const sessionRoom = typeof sessionId === 'string'
      ? socketSessionRoom(sessionId)
      : undefined;
    let tenantRoom: string | undefined;

    try {
      if (
        client.data.sessionHandshakeValidated !== true ||
        typeof sessionId !== 'string' ||
        typeof funcionarioId !== 'string' ||
        (typeof authenticatedTenantId !== 'string' && authenticatedTenantId !== null) ||
        typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) ||
        expiresAt <= Date.now() ||
        !client.connected
      ) {
        throw new Error('Socket session is not ready');
      }

      // Rejoin only after Socket.IO has placed this socket in namespace.sockets.
      await client.join(sessionRoom!);
      client.data.authSessionRoom = sessionRoom;

      const active = await refreshTokenService.isActiveAccessSession(
        sessionId,
        funcionarioId,
        authenticatedTenantId,
      );
      if (!active || expiresAt <= Date.now() || !client.connected) {
        throw new Error('Socket session is not active');
      }

      const tenantId = this.extractTenantId(client);
      if (tenantId !== authenticatedTenantId) {
        throw new Error('Socket tenant changed during authorization');
      }

      if (tenantId) {
        tenantRoom = `tenant_${tenantId}`;
        await client.join(tenantRoom);
      }
      if (!client.connected) throw new Error('Socket disconnected during authorization');

      this.recordTenantConnection(client, tenantId);
      client.data.sessionAuthorized = true;
      this.scheduleSessionExpiry(client);
      if (!completeSocketSessionAuthorization(client, true)) {
        throw new Error('Socket authorization gate was already closed');
      }

      return tenantId;
    } catch {
      BaseTenantGateway._authFailures++;
      client.data.sessionAuthorized = false;
      completeSocketSessionAuthorization(client, false);

      if (client.data.tenantConnectionCounted === true) {
        this.leaveTenantRoom(client);
      } else if (tenantRoom) {
        await Promise.resolve(client.leave(tenantRoom)).catch(() => undefined);
      }
      if (sessionRoom) {
        await Promise.resolve(client.leave(sessionRoom)).catch(() => undefined);
      }
      delete client.data.authSessionRoom;
      client.disconnect(true);
      return null;
    }
  }

  /**
   * Remove cliente do room do tenant
   * Deve ser chamado no handleDisconnect
   */
  protected leaveTenantRoom(client: Socket): void {
    if (client.data.tenantConnectionCounted === true) {
      BaseTenantGateway._activeConnections = Math.max(0, BaseTenantGateway._activeConnections - 1);
      delete client.data.tenantConnectionCounted;
    }
    const expiryTimer = client.data.sessionExpiryTimer;
    if (expiryTimer) clearTimeout(expiryTimer);
    delete client.data.sessionExpiryTimer;
    const tenantId = client.data.tenantId;
    if (tenantId) {
      const roomName = `tenant_${tenantId}`;
      client.leave(roomName);
      this.logger.log(`🏢 Cliente ${client.id} saiu do room: ${roomName}`);
    }
  }

  private scheduleSessionExpiry(client: Socket): void {
    const expiresAt = client.data.sessionExpiresAt;
    if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) {
      client.disconnect(true);
      return;
    }

    const disconnectAtExpiry = () => {
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) {
        client.disconnect(true);
        return;
      }
      client.data.sessionExpiryTimer = setTimeout(
        disconnectAtExpiry,
        Math.min(remaining, 2_147_000_000),
      );
    };

    disconnectAtExpiry();
  }

  /**
   * Emite evento apenas para clientes do tenant especificado
   */
  protected emitToTenant(tenantId: string, event: string, data: any): void {
    const roomName = `tenant_${tenantId}`;
    BaseTenantGateway._totalEvents++;
    this.server.to(roomName).emit(event, data);
    this.logger.debug(`📤 Evento '${event}' emitido para ${roomName}`);
  }

  /**
   * Emite evento para o tenant do cliente
   */
  protected emitToClientTenant(client: Socket, event: string, data: any): void {
    const tenantId = client.data.tenantId;
    if (tenantId) {
      this.emitToTenant(tenantId, event, data);
    } else {
      this.logger.warn(`⚠️ Cliente ${client.id} sem tenant_id, evento não emitido`);
    }
  }

  /**
   * Verifica se cliente pertence ao tenant especificado
   */
  protected isClientInTenant(client: Socket, tenantId: string): boolean {
    return client.data.tenantId === tenantId;
  }

  /**
   * Obtém contagem de clientes conectados por tenant
   */
  protected async getClientCountByTenant(tenantId: string): Promise<number> {
    const roomName = `tenant_${tenantId}`;
    const sockets = await this.server.in(roomName).fetchSockets();
    return sockets.length;
  }
}
