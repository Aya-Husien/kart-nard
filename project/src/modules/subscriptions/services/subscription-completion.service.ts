import { Injectable } from '@nestjs/common';
import { Transaction } from 'sequelize';
import { Subscription } from '../models/subscription.model.js';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';
import { SubscriptionTransitionPolicy } from '../policies/subscription-transition.policy.js';
import { SubscriptionsRepository } from '../repositries/subscriptions.repository.js';

@Injectable()
export class SubscriptionCompletionService {
  constructor(private readonly repository: SubscriptionsRepository) {}

  /**
   * Completes an ACTIVE subscription only after all items in all four weekly
   * orders have reached COMPLETED (including the final return/inspection).
   * The caller must already hold the subscription row lock.
   */
  async completeIfAllWeeklyItemsCompleted(
    subscription: Subscription,
    transaction: Transaction,
  ): Promise<boolean> {
    if (subscription.status !== SubscriptionStatus.ACTIVE) return false;

    const allCompleted = await this.repository.allWeeklyOrderItemsCompleted(
      subscription.id,
      transaction,
    );
    if (!allCompleted) return false;

    SubscriptionTransitionPolicy.assertAllowed(
      subscription.status,
      SubscriptionStatus.COMPLETED,
    );

    const completedAt = await this.repository.getDatabaseNow(transaction);
    await this.repository.markCompleted(subscription, completedAt, transaction);
    return true;
  }
}
