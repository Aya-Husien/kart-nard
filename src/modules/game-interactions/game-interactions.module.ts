import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CustomerInteractionsGuard, AdminInteractionsGuard } from './guards/interaction-role.guard.js';
import { InteractionDb } from './interaction-db.service.js';
import { GameInteractionQueryService } from './game-interaction-query.service.js';

@Module({
  imports: [AuthModule],
  providers: [InteractionDb, CustomerInteractionsGuard, AdminInteractionsGuard, GameInteractionQueryService],
  exports: [InteractionDb, CustomerInteractionsGuard, AdminInteractionsGuard, GameInteractionQueryService],
})
export class GameInteractionsModule {}
