import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { Subscription } from './models/subscription.model.js';
import { SubscriptionWeekSelection } from './models/subscription-week-selection.model.js';
import { SubscriptionsRepository } from './repositries/subscriptions.repository.js';
import { SubscriptionCancellationService } from './services/subscription-cancellation.service.js';
import { SubscriptionsController } from './controllers/subscriptions.controller.js';
import { AdminSubscriptionsController } from './controllers/admin-subscriptions.controller.js';
import { SubscriptionApprovalService } from './services/subscription-approval.service.js';
import { AdminSubscriptionsGuard } from './guards/subscription-role.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { SubscriptionCreationController } from './controllers/subscription-creation.controller.js';
import { CafeSubscriptionController } from './controllers/cafe-subscription.controller.js';
import { SubscriptionCreationService } from './services/subscription-creation.service.js';
import { CustomerSubscriptionsGuard } from './guards/subscription-role.guard.js';
import { SubscriptionGameSelectionController } from './controllers/subscription-game-selection.controller.js';
import { SubscriptionGameSelectionService } from './services/subscription-game-selection.service.js';
import { SubscriptionGameSelectionRepository } from './repositries/subscription-game-selection.repository.js';
import { SubscriptionQueryService } from './services/subscription-query.service.js';
import { SubscriptionRejectionService } from './services/subscription-rejection.service.js';
import { SubscriptionRefundService } from './services/subscription-refund.service.js';
import { SubscriptionExpirationService } from './services/subscription-expiration.service.js';
import { SubscriptionExpirationJob } from './services/subscription-expiration.job.js';
import { SubscriptionCompletionService } from './services/subscription-completion.service.js';
@Module({
  imports: [SequelizeModule.forFeature([Subscription, SubscriptionWeekSelection]),AuthModule],
 
 controllers: [
  SubscriptionsController,
  AdminSubscriptionsController,
  SubscriptionCreationController,
  CafeSubscriptionController,
  SubscriptionGameSelectionController,
],
  providers: [
  SubscriptionsRepository,
  SubscriptionCancellationService,
  SubscriptionCreationService,
  SubscriptionApprovalService,
  AdminSubscriptionsGuard,
  CustomerSubscriptionsGuard,
  SubscriptionGameSelectionService,
  SubscriptionGameSelectionRepository,
  SubscriptionQueryService,
  SubscriptionRejectionService,
  SubscriptionRefundService,
  SubscriptionExpirationService,
  SubscriptionExpirationJob,
  SubscriptionCompletionService,
],
  exports: [
    SequelizeModule,
    SubscriptionsRepository,
    SubscriptionCancellationService,
    SubscriptionCompletionService,
  ],
})
export class SubscriptionsModule {}
