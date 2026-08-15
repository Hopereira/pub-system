import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';
import { redisInsStore, type RedisStore } from 'cache-manager-redis-yet';

export const REDIS_CACHE_RESOURCE = Symbol('REDIS_CACHE_RESOURCE');

export type RedisCacheResourceOptions = {
  host?: string;
  port: number;
  ttl: number;
};

type RedisClientLike = {
  isOpen: boolean;
  isReady: boolean;
  connect(): Promise<unknown>;
  quit(): Promise<unknown>;
  disconnect(): Promise<unknown>;
};

export class RedisCacheResource implements OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheResource.name);
  private closePromise?: Promise<void>;

  private constructor(
    private readonly client?: RedisClientLike,
    private readonly store?: RedisStore,
  ) {}

  static async create(options: RedisCacheResourceOptions): Promise<RedisCacheResource> {
    if (!options.host) return new RedisCacheResource();

    const client = createClient({
      socket: {
        host: options.host,
        port: options.port,
        connectTimeout: 5000,
        reconnectStrategy: (retries: number) => {
          if (retries > 5) return false;
          return Math.min(retries * 500, 3000);
        },
      },
    });

    try {
      await client.connect();
      return new RedisCacheResource(
        client,
        redisInsStore(client as unknown as RedisClientType, { ttl: options.ttl }),
      );
    } catch {
      if (client.isOpen) {
        try {
          await client.disconnect();
        } catch {
          // Redis was unavailable; preserve the existing in-memory fallback.
        }
      }
      return new RedisCacheResource();
    }
  }

  getStore(): RedisStore | undefined {
    return this.store;
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  async close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    if (!this.client?.isOpen) return;

    this.closePromise = (async () => {
      try {
        await this.client?.quit();
      } catch (error) {
        this.logger.warn(`Redis graceful shutdown failed: ${error instanceof Error ? error.message : 'unknown error'}`);
        if (this.client?.isOpen) {
          try {
            await this.client.disconnect();
          } catch (fallbackError) {
            this.logger.error(
              `Redis disconnect fallback failed: ${fallbackError instanceof Error ? fallbackError.message : 'unknown error'}`,
            );
          }
        }
      }
    })();

    return this.closePromise;
  }

  static forTest(client?: RedisClientLike): RedisCacheResource {
    return new RedisCacheResource(client);
  }
}
