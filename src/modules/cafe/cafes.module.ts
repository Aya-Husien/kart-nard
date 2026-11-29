import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { Cafe } from './cafe.model.js';
import { CafeGame } from './cafe-game.model.js';
import { Game } from '../../games/game.model.js';
import { MediaModule } from '../media/media.module.js';
import { CafesService } from './cafes.service.js';
import { CafesController } from './cafes.controller.js';

@Module({
  imports: [SequelizeModule.forFeature([Cafe, CafeGame, Game]), MediaModule],
  controllers: [CafesController],
  providers: [CafesService],
  exports: [CafesService],
})
export class CafesModule {}
