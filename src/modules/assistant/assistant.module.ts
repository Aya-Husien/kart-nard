import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PackagesModule } from '../packages/packages.module.js';
import { StatisticsModule } from '../statistics/statistics.module.js';
import { GamesModule } from '../../games/games.module.js';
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
  providers: [AssistantService, AssistantToolsService, GeminiClient],
})
export class AssistantModule {}
