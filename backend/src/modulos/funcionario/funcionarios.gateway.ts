// Caminho: backend/src/modulos/funcionario/funcionarios.gateway.ts

import { Logger, OnModuleDestroy } from '@nestjs/common';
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
import { SocketSessionRegistry } from '../../auth/socket-session-registry';
import { registerSocketSessionAuthorization } from '../../auth/socket-session-auth';

/**
 * Evento emitido quando funcionário faz login e fica online
 */
export interface FuncionarioOnlineEvent {
  funcionarioId: string;
  nome: string;
  cargo: string;
  terminal: string;
  timestamp: Date;
}

/**
 * Evento emitido quando funcionário faz logout ou perde conexão
 */
export interface FuncionarioOfflineEvent {
  funcionarioId: string;
  timestamp: Date;
}

@WebSocketGateway({
  namespace: 'funcionarios',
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
export class FuncionariosGateway
  extends BaseTenantGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  @WebSocketServer()
  server: Server;

  protected readonly logger = new Logger(FuncionariosGateway.name);
  private unregisterSessionServer?: () => void;

  // Tracking de funcionários online por tenant (funcionarioId -> socketId[])
  private funcionariosOnline = new Map<string, string[]>();

  // Timers para agendar offline (funcionarioId -> timeoutId)
  private offlineTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    jwtService: JwtService,
    private readonly refreshTokenService: RefreshTokenService,
    private readonly socketSessionRegistry: SocketSessionRegistry,
  ) {
    super();
    this.jwtService = jwtService;
  }

  afterInit(server: Server) {
    this.server = server;
    this.unregisterSessionServer = registerSocketSessionAuthorization(
      server,
      this.jwtService,
      this.refreshTokenService,
      this.socketSessionRegistry,
      this.logger,
    );
    this.logger.log('🔌 Gateway de Funcionários inicializado com isolamento por tenant!');
  }

  async handleConnection(client: Socket, ...args: any[]) {
    const tenantId = await this.joinAuthenticatedTenantRoom(client, this.refreshTokenService);
    if (tenantId) {
      this.logger.log(`✅ Cliente ${client.id} conectado ao FuncionariosGateway | Tenant: ${tenantId}`);
    }
  }

  onModuleDestroy() {
    this.unregisterSessionServer?.();
    this.unregisterSessionServer = undefined;
  }

  handleDisconnect(client: Socket) {
    const tenantId = client.data.tenantId;
    const funcionarioId = client.data.funcionarioId;
    
    this.leaveTenantRoom(client);
    
    // Remove do tracking e emite offline se não tiver outras conexões
    if (funcionarioId && tenantId) {
      const sockets = this.funcionariosOnline.get(funcionarioId) || [];
      const filtered = sockets.filter(id => id !== client.id);
      
      if (filtered.length === 0) {
        // Última conexão do funcionário — emite offline após delay
        this.funcionariosOnline.delete(funcionarioId);
        this.agendarOffline(funcionarioId, tenantId);
      } else {
        this.funcionariosOnline.set(funcionarioId, filtered);
      }
    }
    
    this.logger.log(`❌ Cliente desconectado do FuncionariosGateway: ${client.id}`);
  }

  /**
   * Emite evento quando funcionário faz login (ISOLADO POR TENANT)
   */
  emitFuncionarioOnline(event: FuncionarioOnlineEvent, tenantId: string) {
    if (tenantId) {
      this.emitToTenant(tenantId, 'funcionario.online', event);
      this.logger.log(`🔒 Funcionário online emitido para tenant ${tenantId} | Funcionário: ${event.nome} (${event.funcionarioId})`);
    } else {
      this.logger.error(`🚫 Evento funcionario.online sem tenant_id — descartado`);
    }
  }

  /**
   * Emite evento quando funcionário faz logout (ISOLADO POR TENANT)
   */
  emitFuncionarioOffline(event: FuncionarioOfflineEvent, tenantId: string) {
    if (tenantId) {
      this.emitToTenant(tenantId, 'funcionario.offline', event);
      this.logger.log(`🔒 Funcionário offline emitido para tenant ${tenantId} | Funcionário: ${event.funcionarioId}`);
    } else {
      this.logger.error(`🚫 Evento funcionario.offline sem tenant_id — descartado`);
    }
  }

  /**
   * Emite evento para atualizar lista completa de funcionários ativos
   */
  emitFuncionariosAtualizados(tenantId: string) {
    if (tenantId) {
      this.emitToTenant(tenantId, 'funcionarios.atualizados', { timestamp: new Date() });
      this.logger.log(`🔒 Lista de funcionários atualizada emitida para tenant ${tenantId}`);
    }
  }

  /**
   * Registra que funcionário está online (chamado no login via HTTP)
   * Cancela qualquer timer de offline pendente
   */
  registrarFuncionarioOnline(funcionarioId: string) {
    // Cancela timer de offline se existir
    const timer = this.offlineTimers.get(funcionarioId);
    if (timer) {
      clearTimeout(timer);
      this.offlineTimers.delete(funcionarioId);
      this.logger.log(`⏱️ Timer de offline cancelado para ${funcionarioId}`);
    }
  }

  /**
   * Agenda emissão de offline após 30s (para permitir reconexão rápida)
   */
  private agendarOffline(funcionarioId: string, tenantId: string) {
    // Cancela timer anterior se existir
    const timerExistente = this.offlineTimers.get(funcionarioId);
    if (timerExistente) {
      clearTimeout(timerExistente);
    }

    const timer = setTimeout(() => {
      this.emitFuncionarioOffline(
        { funcionarioId, timestamp: new Date() },
        tenantId
      );
      this.offlineTimers.delete(funcionarioId);
    }, 30000); // 30 segundos de grace period

    this.offlineTimers.set(funcionarioId, timer);
    this.logger.log(`⏱️ Offline agendado para ${funcionarioId} em 30s`);
  }
}
