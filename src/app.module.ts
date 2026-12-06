import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { CoreModule } from './core.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { AddressesModule } from './modules/addresses/addresses.module.js';
import { CategoriesModule } from './modules/categories/categories.module.js';
import { GamesModule } from './modules/games/games.module.js';
import { CafesModule } from './modules/cafe/cafes.module.js';
import { CafeReservationsModule } from './modules/cafe-reservations/cafe-reservations.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { FavoritesModule } from './modules/favorites/favorites.module.js';
import { CafeApplicationsModule } from './modules/cafe-application/cafe-applications.module.js';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module.js';
import { PackagesModule } from './modules/packages/packages.module.js';
import { StatisticsModule } from './modules/statistics/statistics.module.js';
import { CacheModule } from './modules/infrastructure/cache/cache.module.js';
import { HealthController } from './health.controller.js';
import { ScheduleModule } from '@nestjs/schedule';
import { CouponsModule } from './modules/coupons/coupons.module.js';
import { AssistantModule } from './modules/assistant/assistant.module.js';

@Module({
  imports: [
    ScheduleModule.forRoot(),

    CoreModule,
    CacheModule,
    AuthModule,
    AddressesModule,
    CategoriesModule,
    GamesModule,
    CafesModule,
    CafeReservationsModule,
    OrdersModule,
    FavoritesModule,
    CafeApplicationsModule,
    SubscriptionsModule,
    PackagesModule,
    StatisticsModule,
    CouponsModule,
    AssistantModule,
  ],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule { }

