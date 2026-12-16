import { Logger, OnModuleDestroy } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { Pedido } from './entities/pedido.entity';
import { Comanda } from '../comanda/entities/comanda.entity';
import { BaseTenantGateway } from '../../common/tenant/gateways/base-tenant.gateway';
import { PublicComandaTokenService } from '../../common/public-comanda/public-comanda-token.service';
import { RefreshTokenService } from '../../auth/refresh-token.service';
import { SocketSessionRegistry } from '../../auth/socket-session-registry';
import { registerSocketSessionAuthorization } from '../../auth/socket-session-auth';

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
export class PedidosGateway
  extends BaseTenantGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  @WebSocketServer()
  server: Server;

  protected readonly logger = new Logger(PedidosGateway.name);
  private unregisterSessionServer?: () => void;

  constructor(
    jwtService: JwtService,
    private readonly publicComandaTokenService: PublicComandaTokenService,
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
    this.logger.log('🔌 Gateway de Pedidos inicializado com isolamento por tenant!');
  }

  async handleConnection(client: Socket, ...args: any[]) {
    const tenantId = await this.joinAuthenticatedTenantRoom(client, this.refreshTokenService);
    if (tenantId) {
      this.logger.log(`✅ Cliente ${client.id} conectado ao tenant: ${tenantId}`);
    }
    // Sem tenantId → conexão pública permitida; a room exige capability.
  }

  onModuleDestroy() {
    this.unregisterSessionServer?.();
    this.unregisterSessionServer = undefined;
  }

  handleDisconnect(client: Socket) {
    this.clearPublicMembership(client);
    this.leaveTenantRoom(client);
    this.logger.log(`❌ Cliente desconectado: ${client.id}`);
  }

  private clearPublicMembership(client: Socket): void {
    const roomName = client.data.publicComandaRoomName as string | undefined;
    const expiryTimer = client.data.publicComandaExpiryTimer as NodeJS.Timeout | undefined;

    if (expiryTimer) {
      clearTimeout(expiryTimer);
    }
    if (roomName) {
      client.leave(roomName);
    }

    client.data.publicComandaMembershipGeneration =
      (client.data.publicComandaMembershipGeneration || 0) + 1;
    delete client.data.publicComandaRoomName;
    delete client.data.publicComandaRoomTenantId;
    delete client.data.publicComandaId;
    delete client.data.publicComandaExpiresAt;
    delete client.data.publicComandaExpiryTimer;
  }

  private schedulePublicMembershipExpiry(
    client: Socket,
    expiresAt: number,
  ): void {
    const generation = (client.data.publicComandaMembershipGeneration || 0) + 1;
    const delay = Math.max(0, expiresAt * 1000 - Date.now());
    const expiryTimer = setTimeout(() => {
      if (client.data.publicComandaMembershipGeneration !== generation) {
        return;
      }
      this.clearPublicMembership(client);
    }, delay);

    const maybeUnref = expiryTimer as NodeJS.Timeout & { unref?: () => void };
    maybeUnref.unref?.();
    client.data.publicComandaMembershipGeneration = generation;
    client.data.publicComandaExpiryTimer = expiryTimer;
  }

  /**
   * Handler para cliente entrar no room de uma comanda específica.
   *
   * Clientes AUTENTICADOS (com tenantId no JWT): entram direto na room tenant-scoped.
   * Clientes PÚBLICOS (sem JWT): DEVEM enviar { comandaId, publicAccessToken } e o
   * token é validado pelo PublicComandaTokenService antes de liberar a room.
   */
  @SubscribeMessage('join_comanda')
  handleJoinComanda(
    client: Socket,
    payload: string | { comandaId: string; publicAccessToken: string },
  ) {
    const clientTenantId = client.data.tenantId;

    // --- Caminho autenticado (funcionário/admin) ---
    if (clientTenantId) {
      const comandaId = typeof payload === 'string' ? payload : payload?.comandaId;
      if (!comandaId) {
        this.logger.warn(`join_comanda sem comandaId de cliente autenticado ${client.id}`);
        return { success: false, error: 'comandaId obrigatório' };
      }
      const roomName = `comanda_${clientTenantId}_${comandaId}`;
      client.join(roomName);
      this.logger.log(`Cliente autenticado ${client.id} entrou no room: ${roomName}`);
      return { success: true, room: roomName };
    }

    // --- Caminho público (cliente sem JWT) ---
    if (typeof payload === 'string' || !payload?.publicAccessToken) {
      this.logger.warn(
        `join_comanda público sem token rejeitado — cliente ${client.id}`,
      );
      return { success: false, error: 'Acesso público da comanda não autorizado.' };
    }

    const { comandaId, publicAccessToken } = payload;

    try {
      const tokenPayload = this.publicComandaTokenService.verify(
        publicAccessToken,
        comandaId,
      );
      const roomName = `public_comanda_${tokenPayload.tenantId}_${comandaId}`;

      // Verify first. A rejected replacement must not evict a valid room.
      this.clearPublicMembership(client);
      client.join(roomName);
      client.data.publicComandaRoomTenantId = tokenPayload.tenantId;
      client.data.publicComandaId = comandaId;
      client.data.publicComandaRoomName = roomName;
      client.data.publicComandaExpiresAt = tokenPayload.exp;
      this.schedulePublicMembershipExpiry(client, tokenPayload.exp);
      this.logger.log(`Cliente público ${client.id} entrou no room: ${roomName}`);
      return { success: true, room: roomName };
    } catch (err) {
      this.logger.warn(
        `join_comanda token inválido — cliente ${client.id}: ${err.message}`,
      );
      return { success: false, error: 'Acesso público da comanda não autorizado.' };
    }
  }

  /**
   * Handler para cliente sair do room de uma comanda.
   */
  @SubscribeMessage('leave_comanda')
  handleLeaveComanda(
    client: Socket,
    payload: string | { comandaId: string },
  ) {
    const clientTenantId = client.data.tenantId;
    const comandaId = typeof payload === 'string' ? payload : payload?.comandaId;

    if (clientTenantId) {
      if (!comandaId) return { success: false, error: 'comandaId obrigatório' };
      const roomName = `comanda_${clientTenantId}_${comandaId}`;
      client.leave(roomName);
      return { success: true, room: roomName };
    }

    const publicRoomName = client.data.publicComandaRoomName as string | undefined;
    if (publicRoomName) {
      this.clearPublicMembership(client);
      return { success: true, room: publicRoomName };
    }

    return { success: true };
  }

  emitNovoPedido(pedido: Pedido, tenantId?: string) {
    const targetTenantId = tenantId || (pedido as any).tenantId;
    
    // 🔍 DEBUG: Log para verificar estrutura do pedido
    this.logger.debug(`📊 emitNovoPedido - pedido.id: ${pedido.id}, comanda: ${pedido.comanda?.id || 'NULL'}, tenantId: ${targetTenantId || 'NULL'}`);
    
    if (targetTenantId) {
      // ✅ ISOLADO: Emite apenas para o tenant do pedido
      this.emitToTenant(targetTenantId, 'novo_pedido', pedido);
      this.logger.log(
        `🔒 Evento 'novo_pedido' emitido para tenant ${targetTenantId} | Pedido: ${pedido.id}`,
      );

      // Emite eventos específicos por ambiente de preparo (também isolados)
      if (pedido.itens && pedido.itens.length > 0) {
        const ambientesNotificados = new Set<string>();

        pedido.itens.forEach((item) => {
          if (
            item.produto?.ambiente?.id &&
            !ambientesNotificados.has(item.produto.ambiente.id)
          ) {
            const ambienteId = item.produto.ambiente.id;
            this.emitToTenant(targetTenantId, `novo_pedido_ambiente:${ambienteId}`, pedido);
            this.logger.log(`📤 Evento 'novo_pedido_ambiente:${ambienteId}' emitido para tenant ${targetTenantId}`);
            ambientesNotificados.add(ambienteId);
          }
        });
      }
      
      // Emite payload sanitizado para clientes públicos (sem dados internos)
      if (pedido.comanda?.id) {
        const publicRoom = `public_comanda_${targetTenantId}_${pedido.comanda.id}`;
        this.server.to(publicRoom).emit('novo_pedido', this.sanitizePublicPedido(pedido));
        this.logger.log(`📤 Evento 'novo_pedido' (público) emitido para room: ${publicRoom}`);
      }
    } else {
      this.logger.error(`🚫 Pedido ${pedido.id} sem tenant_id — evento descartado (sem broadcast)`);
    }
  }

  emitStatusAtualizado(pedido: Pedido, tenantId?: string) {
    const targetTenantId = tenantId || (pedido as any).tenantId;
    
    // 🔍 DEBUG: Log para verificar estrutura do pedido
    this.logger.debug(`📊 emitStatusAtualizado - pedido.id: ${pedido.id}, comanda: ${pedido.comanda ? pedido.comanda.id : 'NULL'}, tenantId: ${targetTenantId}`);
    
    if (targetTenantId) {
      this.emitToTenant(targetTenantId, 'status_atualizado', pedido);
      this.logger.log(
        `🔒 Evento 'status_atualizado' emitido para tenant ${targetTenantId} | Pedido: ${pedido.id}`,
      );

      if (pedido.itens && pedido.itens.length > 0) {
        const ambientesNotificados = new Set<string>();

        pedido.itens.forEach((item) => {
          if (
            item.produto?.ambiente?.id &&
            !ambientesNotificados.has(item.produto.ambiente.id)
          ) {
            const ambienteId = item.produto.ambiente.id;
            this.emitToTenant(targetTenantId, `status_atualizado_ambiente:${ambienteId}`, pedido);
            ambientesNotificados.add(ambienteId);
          }
        });
      }
      
      // Emite payload sanitizado para clientes públicos
      if (pedido.comanda?.id) {
        const publicRoom = `public_comanda_${targetTenantId}_${pedido.comanda.id}`;
        this.server.to(publicRoom).emit('status_atualizado', this.sanitizePublicPedido(pedido));
        this.logger.log(`📤 Evento 'status_atualizado' (público) emitido para room: ${publicRoom}`);
      } else {
        this.logger.warn(`⚠️ Pedido ${pedido.id} não tem comanda associada para emitir evento!`);
      }
    } else {
      this.logger.error(`🚫 Pedido ${pedido.id} sem tenant_id — evento descartado (sem broadcast)`);
    }
  }

  // ==================================================================
  // ## Notificação de comanda atualizada (ISOLADO POR TENANT) ##
  // ==================================================================
  emitComandaAtualizada(comanda: Comanda, tenantId?: string) {
    const targetTenantId = tenantId || (comanda as any).tenantId;
    
    if (targetTenantId) {
      this.emitToTenant(targetTenantId, 'comanda_atualizada', comanda);
      this.logger.log(
        `🔒 Evento 'comanda_atualizada' emitido para tenant ${targetTenantId} | Comanda: ${comanda.id}`,
      );
    } else {
      this.logger.error(`🚫 Comanda ${comanda.id} sem tenant_id — evento descartado (sem broadcast)`);
    }
    
    // Emite payload sanitizado para clientes públicos na room tenant-scoped
    if (targetTenantId && comanda.id) {
      const publicRoom = `public_comanda_${targetTenantId}_${comanda.id}`;
      this.server.to(publicRoom).emit('comanda_atualizada', this.sanitizePublicComanda(comanda));
      this.logger.log(`📤 Evento 'comanda_atualizada' (público) emitido para room: ${publicRoom}`);
    }
  }

  // ==================================================================
  // ## Nova comanda criada (ISOLADO POR TENANT) ##
  // ==================================================================
  emitNovaComanda(comanda: Comanda, tenantId?: string) {
    const targetTenantId = tenantId || (comanda as any).tenantId;
    
    if (targetTenantId) {
      this.emitToTenant(targetTenantId, 'nova_comanda', comanda);
      this.logger.log(
        `🔒 Evento 'nova_comanda' emitido para tenant ${targetTenantId} | Comanda: ${comanda.id}`,
      );
    } else {
      this.logger.error(`🚫 Comanda ${comanda.id} sem tenant_id — evento descartado (sem broadcast)`);
    }
  }

  /**
   * Retorna payload sanitizado de pedido para clientes públicos.
   * Remove dados internos (funcionário, metadados operacionais, observações internas).
   */
  private sanitizePublicPedido(pedido: Pedido): Record<string, unknown> {
    return {
      id: pedido.id,
      status: pedido.status,
      data: pedido.data,
      comanda: pedido.comanda ? { id: pedido.comanda.id } : undefined,
      itens: pedido.itens?.map((item) => ({
        id: item.id,
        status: item.status,
        quantidade: item.quantidade,
        produto: item.produto ? { id: item.produto.id, nome: item.produto.nome } : undefined,
      })),
    };
  }

  /**
   * Retorna payload sanitizado de comanda para clientes públicos.
   * Remove dados financeiros internos, observações e dados de funcionário.
   */
  private sanitizePublicComanda(comanda: Comanda): Partial<Comanda> {
    return {
      id: comanda.id,
      status: comanda.status,
      pedidos: comanda.pedidos?.map((p) => ({
        id: p.id,
        status: p.status,
        itens: p.itens?.map((item) => ({
          id: item.id,
          status: item.status,
          quantidade: item.quantidade,
          produto: item.produto ? { id: item.produto.id, nome: item.produto.nome } : undefined,
        })),
      })) as any,
    };
  }

  /**
   * Emite evento quando uma nova movimentação é registrada no caixa
   * Atualiza em tempo real o resumo do caixa (ISOLADO POR TENANT)
   */
  emitCaixaAtualizado(aberturaCaixaId: string, tenantId?: string) {
    if (tenantId) {
      this.emitToTenant(tenantId, 'caixa_atualizado', { aberturaCaixaId });
      this.logger.log(
        `🔒 Evento 'caixa_atualizado' emitido para tenant ${tenantId} | Caixa: ${aberturaCaixaId}`,
      );
    } else {
      this.logger.error(`🚫 Caixa ${aberturaCaixaId} sem tenant_id — evento descartado (sem broadcast)`);
    }
  }
}
