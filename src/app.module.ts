import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { CoreModule } from './core.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { AddressesModule } from './modules/addresses/addresses.module.js';
import { CategoriesModule } from './modules/categories/categories.module.js';
import { GamesModule } from './games/games.module.js';
import { CafesModule } from './modules/cafe/cafes.module.js';
// import { GamesModule } from './modules/games/games.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';

@Module({
  imports: [
    CoreModule,
    AuthModule,
    AddressesModule,
    CategoriesModule,
    GamesModule,
    CafesModule,
    OrdersModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule { }
