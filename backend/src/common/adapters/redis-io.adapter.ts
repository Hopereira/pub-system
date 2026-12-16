import { IoAdapter } from '@nestjs/platform-socket.io';
import { INestApplication, Logger } from '@nestjs/common';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import { Server, ServerOptions } from 'socket.io';

/**
 * RedisIoAdapter — Socket.IO adapter com Redis para multi-node
 *
 * Quando SOCKET_IO_REDIS_ENABLED=true, usa Redis pub/sub para
 * propagar eventos entre múltiplas instâncias do backend.
 *
 * Sem a flag, funciona como single-node (IoAdapter padrão).
 *
 * ROLLBACK: Setar SOCKET_IO_REDIS_ENABLED=false + restart
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly logger = new Logger(RedisIoAdapter.name);
  private adapterConstructor: ReturnType<typeof createAdapter> | null = null;
  private pubClient?: ReturnType<typeof createClient>;
  private subClient?: ReturnType<typeof createClient>;

  constructor(app: INestApplication) {
    super(app);
  }

  async connectToRedis(requireConnection = false): Promise<boolean> {
    const redisHost = process.env.REDIS_HOST || 'localhost';
    const redisPort = process.env.REDIS_PORT || '6379';
    const redisUrl = `redis://${redisHost}:${redisPort}`;

    try {
      this.pubClient = createClient({ url: redisUrl });
      this.subClient = this.pubClient.duplicate();

      await Promise.all([this.pubClient.connect(), this.subClient.connect()]);

      this.adapterConstructor = createAdapter(this.pubClient, this.subClient);
      this.logger.log(`🔌 Socket.IO Redis adapter connected (${redisUrl})`);
      return true;
    } catch (error) {
      await this.releaseRedisClients(true);
      if (requireConnection) {
        throw new Error('Socket.IO Redis adapter connection is required but unavailable');
      }
      this.logger.warn(
        `⚠️ Socket.IO Redis adapter failed — falling back to single-node: ${error.message}`,
      );
      this.adapterConstructor = null;
      return false;
    }
  }

  async closeRedisClients(): Promise<void> {
    await this.releaseRedisClients(false);
  }

  private async releaseRedisClients(forceDisconnect: boolean): Promise<void> {
    this.adapterConstructor = null;
    const clients = [this.pubClient, this.subClient].filter(Boolean);
    this.pubClient = undefined;
    this.subClient = undefined;
    await Promise.all(clients.map(async (client) => {
      if (forceDisconnect) {
        await client?.disconnect().catch(() => undefined);
        return;
      }
      try {
        if (client?.isOpen) await client.quit();
        else await client?.disconnect();
      } catch {
        await client?.disconnect().catch(() => undefined);
      }
    }));
  }

  async close(server: Server): Promise<void> {
    await super.close(server);
  }

  createIOServer(port: number, options?: ServerOptions): any {
    const server = super.createIOServer(port, options);

    if (this.adapterConstructor) {
      server.adapter(this.adapterConstructor);
      this.logger.log('✅ Socket.IO using Redis adapter (multi-node ready)');
    } else {
      this.logger.log('📡 Socket.IO using default adapter (single-node)');
    }

    return server;
  }
}
