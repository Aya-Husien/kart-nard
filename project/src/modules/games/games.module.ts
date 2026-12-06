import { Module } from '@nestjs/common';
import { GamesService } from './services/games.service.js';
import { GamesController } from './controllers/games.controller.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { MediaModule } from '../media/media.module.js';
import { Game } from './game.model.js';
import { SequelizeModule } from '@nestjs/sequelize';
import { AdminGamesController } from './controllers/admin-games.controller.js';
import { AdminGamesService } from './services/admin-games.service.js';
import { Media } from '../media/media.model.js';
import { AuthModule } from '../auth/auth.module.js';


@Module({
imports: [SequelizeModule.forFeature([Game,Media]), MediaModule, ReviewsModule,AuthModule],
  controllers: [GamesController,AdminGamesController],
  providers: [GamesService,AdminGamesService],
  exports: [GamesService],
})
export class GamesModule {}
