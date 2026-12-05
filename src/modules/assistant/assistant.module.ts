import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { Redis } from 'ioredis';
import { Logger } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { CustomerOrdersGuard } from '../orders/guards/order-role.guard.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PackagesModule } from '../packages/packages.module.js';
import { StatisticsModule } from '../statistics/statistics.module.js';
import { GamesModule } from '../../games/games.module.js';
import { ASSISTANT_REDIS, DraftStore } from './actions/draft.store.js';
import { OrderActionsService } from './actions/order-actions.service.js';
import { AssistantController } from './assistant.controller.js';
import { AssistantService } from './assistant.service.js';
import { AssistantToolsService } from './assistant-tools.service.js';
import { GeminiClient } from './gemini.client.js';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 30 }]),
    AuthModule,
    GamesModule,
    CategoriesModule,
    PackagesModule,
    StatisticsModule,
    OrdersModule,
  ],
  controllers: [AssistantController],
  providers: [
    AssistantService,
    AssistantToolsService,
    GeminiClient,
    OrderActionsService,
    DraftStore,
    CustomerOrdersGuard,
    {
      // Same Redis as the queues (REDIS_HOST / REDIS_PORT / REDIS_PASSWORD). Short timeouts so a
      // Redis outage turns into a friendly "try again" message instead of a hanging chat.
      provide: ASSISTANT_REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const redis = new Redis({
          host: config.get<string>('REDIS_HOST') ?? 'localhost',
          port: Number(config.get<string>('REDIS_PORT') ?? 6379),
          password: config.get<string>('REDIS_PASSWORD') || undefined,
          maxRetriesPerRequest: 1,
          commandTimeout: 2000,
          retryStrategy: (times: number) => Math.min(times * 500, 5000),
        });
        const logger = new Logger('AssistantRedis');
        redis.on('error', (error: Error) => logger.warn(`Redis error: ${error.message}`));
        return redis;
      },
    },
  ],
})
export class AssistantModule {}
