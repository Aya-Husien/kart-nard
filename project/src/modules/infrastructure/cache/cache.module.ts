import { Global, Logger, Module } from '@nestjs/common';
import { Redis } from 'ioredis';
import { CACHE_REDIS, RedisCacheService } from './redis-cache.service.js';

/**
 * Off under unit tests, the integration runner (it wipes tables directly, which no
 * invalidation could see) and when LIST_CACHE_DISABLED=true (kill switch).
 */
export function listCacheEnabled(): boolean {
  return (
    process.env.NODE_ENV !== 'test' &&
    process.env.ORDERS_TEST_CONFIRM !== 'YES' &&
    process.env.LIST_CACHE_DISABLED !== 'true'
  );
}

@Global()
@Module({
  providers: [
    {
      // Same Redis as the queues. Fail fast (no offline queue, short timeout) so a Redis
      // outage costs a database read, never a hanging request.
      provide: CACHE_REDIS,
      useFactory: () => {
        if (!listCacheEnabled()) return null;
        const redis = new Redis({
          host: process.env.REDIS_HOST ?? 'localhost',
          port: Number(process.env.REDIS_PORT ?? 6379),
          password: process.env.REDIS_PASSWORD || undefined,
          maxRetriesPerRequest: 1,
          commandTimeout: 500,
          enableOfflineQueue: false,
          retryStrategy: (times: number) => Math.min(times * 500, 5000),
        });
        const logger = new Logger('CacheRedis');
        redis.on('error', (error: Error) => logger.warn(`Redis error: ${error.message}`));
        return redis;
      },
    },
    RedisCacheService,
  ],
  exports: [RedisCacheService],
})
export class CacheModule {}
