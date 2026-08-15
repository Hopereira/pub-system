import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { REDIS_CACHE_RESOURCE, RedisCacheResource } from './redis-cache-resource';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: REDIS_CACHE_RESOURCE,
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) =>
        RedisCacheResource.create({
          host: configService.get<string>('REDIS_HOST'),
          port: configService.get<number>('REDIS_PORT', 6379),
          ttl: 3600 * 1000,
        }),
    },
  ],
  exports: [REDIS_CACHE_RESOURCE],
})
export class RedisCacheResourceModule {}
