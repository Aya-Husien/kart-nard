import { Module } from '@nestjs/common';
import { GamesService } from './games.service.js';
import { GamesController } from './games.controller.js';
import { ReviewsModule } from '../modules/reviews/reviews.module.js';
import { MediaModule } from '../modules/media/media.module.js';
import { Game } from './game.model.js';
import { SequelizeModule } from '@nestjs/sequelize';

@Module({
imports: [SequelizeModule.forFeature([Game]), MediaModule, ReviewsModule],
  controllers: [GamesController],
  providers: [GamesService],
})
export class GamesModule {}
