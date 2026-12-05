import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { RefundStatus } from '../enums/subscription-status.enum.js';
import { SubscriptionsRepository } from '../repositries/subscriptions.repository.js';

@Injectable()
export class SubscriptionRefundService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: SubscriptionsRepository,
  ) {}

  async completeRefund(subscriptionId: number) {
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

        if (subscription.refund_status !== RefundStatus.PENDING) {
          throw new ConflictException({
            code: 'SUBSCRIPTION_REFUND_NOT_PENDING',
            message: 'Only a pending refund can be marked as completed',
          });
        }

        const refundedAt = await this.repository.getDatabaseNow(transaction);
        await this.repository.markRefundCompleted(subscription, refundedAt, transaction);

        return {
          id: subscription.id,
          refund_status: RefundStatus.COMPLETED,
          refund_amount: subscription.refund_amount,
          refunded_at: refundedAt,
        };
      },
    );
  }
}
