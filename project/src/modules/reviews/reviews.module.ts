import { Module } from '@nestjs/common';
import { GameInteractionsModule } from '../game-interactions/game-interactions.module.js';
import { GameReviewsController } from './game-reviews.controller.js';
import { ReviewsController } from './reviews.controller.js';
import { AdminReviewsController } from './admin-reviews.controller.js';
import { ReviewsService } from './reviews.service.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule, GameInteractionsModule],
  controllers: [GameReviewsController, ReviewsController, AdminReviewsController],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule { }
