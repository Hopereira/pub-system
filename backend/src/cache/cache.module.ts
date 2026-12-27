import { Module, Global, Logger } from '@nestjs/common';
import { CacheModule } from '@nestjs/cache-manager';
import { KeyvAdapter } from 'cache-manager';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CacheInvalidationService } from './cache-invalidation.service';
import { REDIS_CACHE_RESOURCE, RedisCacheResource } from './redis-cache-resource';
import { RedisCacheResourceModule } from './redis-cache-resource.module';

export function createRedisCacheOptions(store: NonNullable<ReturnType<RedisCacheResource['getStore']>>) {
  return { stores: [new KeyvAdapter(store)], ttl: 3600 * 1000 };
}

@Global()
@Module({
  imports: [
    RedisCacheResourceModule,
    CacheModule.registerAsync({
      imports: [ConfigModule, RedisCacheResourceModule],
      inject: [ConfigService, REDIS_CACHE_RESOURCE],
      useFactory: async (configService: ConfigService, resource: RedisCacheResource) => {
        const logger = new Logger('CacheModule');
        const redisHost = configService.get<string>('REDIS_HOST');
        const redisPort = configService.get<number>('REDIS_PORT', 6379);
        const store = resource.getStore();
        if (store) {
          logger.log(`🔴 Redis conectado (${redisHost}:${redisPort}) — cache centralizado`);
          return createRedisCacheOptions(store);
        }

        if (redisHost) {
          logger.warn(`⚠️ Redis indisponível (${redisHost}:${redisPort}) — fallback para memória`);
        } else {
          logger.log('📦 Usando cache em memória (keyv) — REDIS_HOST não configurado');
        }
        return { ttl: 3600 * 1000, max: 100 };
      },
    }),
  ],
  providers: [CacheInvalidationService],
  exports: [CacheModule, CacheInvalidationService],
})
export class AppCacheModule {}
