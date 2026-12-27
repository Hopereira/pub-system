import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';
import { redisInsStore, type RedisStore } from 'cache-manager-redis-yet';

export const REDIS_CACHE_RESOURCE = Symbol('REDIS_CACHE_RESOURCE');
const GENERATION_RECOVERY_RETRY_MS = 1000;
const GLOBAL_CACHE_EPOCH_KEY = 'pubsystem:cache-epoch:v1:global';
const TENANT_CACHE_EPOCH_PREFIX = 'pubsystem:cache-epoch:v1:tenant:';

export type RedisCacheResourceOptions = {
  host?: string;
  port: number;
  ttl: number;
};

type RedisClientLike = {
  isOpen: boolean;
  isReady: boolean;
  on?(event: 'error', listener: (error: Error & { code?: string }) => void): unknown;
  on?(event: 'ready', listener: () => void): unknown;
  connect(): Promise<unknown>;
  get?(key: string): Promise<string | null>;
  incr?(key: string): Promise<number>;
  quit(): Promise<unknown>;
  disconnect(): Promise<unknown>;
};

export class RedisCacheResource implements OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheResource.name);
  private readonly redisErrorHandler = (error: Error & { code?: string }) => {
    const code = error?.code || error?.name || 'unknown';
    this.connectionWasLost = true;
    this.generationReady = false;
    this.logger.warn(`Redis cache client connection error (${code})`);
  };
  private closePromise?: Promise<void>;
  private hasBeenReady = false;
  private connectionWasLost = false;
  private generationReady = false;
  private recoveryPromise?: Promise<boolean>;
  private nextRecoveryAttemptAt = 0;

  private constructor(
    private readonly client?: RedisClientLike,
    private readonly store?: RedisStore,
    private readonly redisConfigured = false,
  ) {
    this.generationReady = Boolean(redisConfigured && this.client?.isReady);
    this.hasBeenReady = this.generationReady;
    this.client?.on?.('error', this.redisErrorHandler);
    this.client?.on?.('ready', () => {
      if (this.hasBeenReady && this.connectionWasLost) {
        this.recoveryPromise = this.bumpGlobalCacheEpoch();
      }
      this.hasBeenReady = true;
      this.connectionWasLost = false;
    });
  }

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
        true,
      );
    } catch {
      if (client.isOpen) {
        try {
          await client.disconnect();
        } catch {
          // Redis was unavailable; preserve the existing in-memory fallback.
        }
      }
      // Keep the configured client so later requests can attempt a bounded reconnect.
      // The cache module still starts with its in-memory store because no Redis store
      // is available yet; tenant cache keys remain bypassed until the shared epoch is safe.
      return new RedisCacheResource(client as unknown as RedisClientLike, undefined, true);
    }
  }

  getStore(): RedisStore | undefined {
    return this.store;
  }

  isRedisConfigured(): boolean {
    return this.redisConfigured;
  }

  async getTenantCacheEpoch(tenantId: string): Promise<string | null> {
    if (!this.redisConfigured) return null;
    if (!(await this.ensureGenerationReady()) || !this.client?.get) return null;

    try {
      const globalEpoch = await this.client.get(GLOBAL_CACHE_EPOCH_KEY);
      const tenantEpoch = await this.client.get(`${TENANT_CACHE_EPOCH_PREFIX}${tenantId}`);
      return `${globalEpoch ?? '0'}:${tenantEpoch ?? '0'}`;
    } catch {
      this.logger.warn('Redis cache epoch read failed; tenant cache bypassed');
      this.generationReady = false;
      this.connectionWasLost = true;
      this.recoveryPromise = this.bumpGlobalCacheEpoch();
      return null;
    }
  }

  async incrementTenantCacheEpoch(tenantId: string): Promise<boolean> {
    if (!this.redisConfigured) return false;
    if (!(await this.ensureGenerationReady()) || !this.client?.incr) return false;

    try {
      await this.client.incr(`${TENANT_CACHE_EPOCH_PREFIX}${tenantId}`);
      return true;
    } catch {
      this.logger.warn('Redis cache epoch increment failed; tenant cache bypassed');
      this.generationReady = false;
      this.connectionWasLost = true;
      this.recoveryPromise = this.bumpGlobalCacheEpoch();
      return false;
    }
  }

  private async ensureGenerationReady(): Promise<boolean> {
    if (!this.client) {
      this.connectionWasLost = true;
      this.generationReady = false;
      return false;
    }

    if (!this.client.isReady) {
      this.connectionWasLost = true;
      this.generationReady = false;
      if (!this.client.isOpen && Date.now() >= this.nextRecoveryAttemptAt) {
        this.nextRecoveryAttemptAt = Date.now() + GENERATION_RECOVERY_RETRY_MS;
        this.recoveryPromise = this.reconnectAndBumpGlobalCacheEpoch();
      }
      if (this.recoveryPromise && (await this.recoveryPromise)) {
        this.connectionWasLost = false;
        this.nextRecoveryAttemptAt = 0;
        return true;
      }
      return false;
    }

    if (this.generationReady) return true;
    if (this.recoveryPromise && (await this.recoveryPromise)) {
      this.connectionWasLost = false;
      this.nextRecoveryAttemptAt = 0;
      return true;
    }
    if (Date.now() < this.nextRecoveryAttemptAt) return false;

    this.nextRecoveryAttemptAt = Date.now() + GENERATION_RECOVERY_RETRY_MS;
    this.recoveryPromise = this.bumpGlobalCacheEpoch();
    const recovered = await this.recoveryPromise;
    if (recovered) {
      this.connectionWasLost = false;
      this.nextRecoveryAttemptAt = 0;
    }
    return recovered;
  }

  private async reconnectAndBumpGlobalCacheEpoch(): Promise<boolean> {
    if (!this.client) return false;
    try {
      if (!this.client.isOpen) await this.client.connect();
      if (!this.client.isReady) return false;
      return await this.bumpGlobalCacheEpoch();
    } catch {
      this.generationReady = false;
      if (this.client.isOpen && !this.client.isReady) {
        try {
          await this.client.disconnect();
        } catch {
          // Keep cache bypassed; a later request may retry after the backoff.
        }
      }
      return false;
    }
  }

  private async bumpGlobalCacheEpoch(): Promise<boolean> {
    if (!this.client?.isReady || !this.client.incr) {
      this.generationReady = false;
      return false;
    }
    try {
      await this.client.incr(GLOBAL_CACHE_EPOCH_KEY);
      this.generationReady = true;
      return true;
    } catch {
      this.generationReady = false;
      return false;
    }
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

  static forTest(
    client?: RedisClientLike,
    store?: RedisStore,
    redisConfigured = Boolean(client),
  ): RedisCacheResource {
    return new RedisCacheResource(client, store, redisConfigured);
  }
}
