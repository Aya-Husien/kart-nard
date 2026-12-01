import { Module } from '@nestjs/common';
import { GameInteractionsModule } from '../game-interactions/game-interactions.module.js';
import { FavoritesController } from './favorites.controller.js';
import { FavoritesService } from './favorites.service.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule, GameInteractionsModule],
  controllers: [FavoritesController],
  providers: [FavoritesService],
})
export class FavoritesModule { }
