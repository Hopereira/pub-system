import { Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { BaseTenantGateway } from '../../common/tenant/gateways/base-tenant.gateway';
import { RefreshTokenService } from '../../auth/refresh-token.service';

@WebSocketGateway({
  cors: {
    origin: [
      process.env.FRONTEND_URL || 'http://localhost:3001',
      'http://localhost:3001',
      'https://pub-system.vercel.app',
      'https://pubsystem.com.br',
      'https://www.pubsystem.com.br',
      /\.pubsystem\.com\.br$/, // Subdomínios curinga
    ].filter(Boolean),
    credentials: true,
  },
})
export class TurnoGateway
  extends BaseTenantGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  protected readonly logger = new Logger(TurnoGateway.name);

  constructor(
    jwtService: JwtService,
    private readonly refreshTokenService: RefreshTokenService,
  ) {
    super();
    this.jwtService = jwtService;
  }

  afterInit(server: Server) {
    this.server = server;
    server.use((client, next) => {
      this.authorizeSocketSession(client)
        .then((session) => {
          if (session.authenticated) {
            client.data.sessionAuthorized = true;
            client.data.authenticatedTenantId = session.tenantId;
          }
          next();
        })
        .catch(() => {
          this.logger.warn('Handshake Socket.IO recusado: sessão inválida ou revogada');
          next(new Error('Unauthorized'));
        });
    });
    this.logger.log('🔌 Gateway de Turnos inicializado com isolamento por tenant!');
  }

  handleConnection(client: Socket, ...args: any[]) {
    const token = this.getHandshakeToken(client);
    if (token !== undefined && client.data.sessionAuthorized !== true) {
      client.disconnect(true);
      return;
    }
    const tenantId = this.joinTenantRoom(client);
    if (token !== undefined && tenantId !== client.data.authenticatedTenantId) {
      client.disconnect(true);
      return;
    }
    if (tenantId) {
      this.logger.log(`✅ Cliente ${client.id} conectado ao TurnoGateway | Tenant: ${tenantId}`);
    }
    // Sem tenantId → BaseTenantGateway já desconectou o cliente
  }

  private getHandshakeToken(client: Socket): string | undefined {
    const authToken = client.handshake.auth?.token;
    const authorization = client.handshake.headers?.authorization;
    const rawToken = typeof authToken === 'string' && authToken.length > 0
      ? authToken
      : typeof authorization === 'string'
        ? authorization
        : undefined;

    return rawToken?.replace(/^Bearer\s+/i, '');
  }

  private async authorizeSocketSession(
    client: Socket,
  ): Promise<{ authenticated: boolean; tenantId: string | null }> {
    const token = this.getHandshakeToken(client);
    if (token === undefined) return { authenticated: false, tenantId: null };

    const payload = this.jwtService.verify(token) as {
      sid?: unknown;
      sub?: unknown;
      tenantId?: unknown;
    };

    if (
      typeof payload?.sid !== 'string' ||
      typeof payload?.sub !== 'string' ||
      (typeof payload?.tenantId !== 'string' && payload?.tenantId !== null) ||
      !(await this.refreshTokenService.isActiveAccessSession(
        payload.sid,
        payload.sub,
        payload.tenantId as string | null,
      ))
    ) {
      throw new Error('Socket session is not active');
    }

    return { authenticated: true, tenantId: payload.tenantId as string | null };
  }

  handleDisconnect(client: Socket) {
    this.leaveTenantRoom(client);
    this.logger.log(`❌ Cliente desconectado do TurnoGateway: ${client.id}`);
  }

  /**
   * Emite evento quando funcionário faz check-in (ISOLADO POR TENANT)
   */
  emitCheckIn(turno: any, tenantId?: string) {
    const targetTenantId = tenantId || turno.tenantId;
    
    if (targetTenantId) {
      this.emitToTenant(targetTenantId, 'funcionario_check_in', turno);
      this.logger.log(`🔒 Check-in emitido para tenant ${targetTenantId} | Funcionário: ${turno.funcionarioId}`);
    } else {
      this.logger.error(`🚫 Turno sem tenant_id — evento descartado (sem broadcast)`);
    }
  }

  /**
   * Emite evento quando funcionário faz check-out (ISOLADO POR TENANT)
   */
  emitCheckOut(turno: any, tenantId?: string) {
    const targetTenantId = tenantId || turno.tenantId;
    
    if (targetTenantId) {
      this.emitToTenant(targetTenantId, 'funcionario_check_out', turno);
      this.logger.log(`🔒 Check-out emitido para tenant ${targetTenantId} | Funcionário: ${turno.funcionarioId}`);
    } else {
      this.logger.error(`🚫 Turno sem tenant_id — evento descartado (sem broadcast)`);
    }
  }

  /**
   * Emite evento quando lista de funcionários ativos muda (ISOLADO POR TENANT)
   */
  emitFuncionariosAtualizados(tenantId?: string) {
    if (tenantId) {
      this.emitToTenant(tenantId, 'funcionarios_ativos_atualizado', {});
      this.logger.log(`🔒 Funcionários atualizados emitido para tenant ${tenantId}`);
    } else {
      this.logger.error(`🚫 Sem tenant_id — evento descartado (sem broadcast)`);
    }
  }
}
