import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';
import { SubscriptionTransitionPolicy } from '../policies/subscription-transition.policy.js';
import { SubscriptionsRepository } from '../repositries/subscriptions.repository.js';

@Injectable()
export class SubscriptionRejectionService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: SubscriptionsRepository,
  ) {}

  async reject(subscriptionId: number, adminId: number) {
    return this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
      async (transaction) => {
        const subscription = await this.repository.lockById(subscriptionId, transaction);
        if (!subscription) {
          throw new NotFoundException({
            code: 'SUBSCRIPTION_NOT_FOUND',
            message: 'Subscription not found',
          });
        }

        SubscriptionTransitionPolicy.assertAllowed(
          subscription.status,
          SubscriptionStatus.REJECTED,
        );

        const rejectedAt = await this.repository.getDatabaseNow(transaction);
        await this.repository.markRejected(
          subscription,
          adminId,
          rejectedAt,
          transaction,
        );

        return {
          id: subscription.id,
          status: SubscriptionStatus.REJECTED,
          handled_by: adminId,
          rejected_at: rejectedAt,
        };
      },
    );
  }
}
