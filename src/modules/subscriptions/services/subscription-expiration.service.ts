import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import {
  RefundReason,
  SubscriptionStatus,
} from '../enums/subscription-status.enum.js';
import { RefundStrategyFactory } from '../policies/refunds/refund-strategy.factory.js';
import { SubscriptionTransitionPolicy } from '../policies/subscription-transition.policy.js';
import { SubscriptionsRepository } from '../repositries/subscriptions.repository.js';

const BATCH_SIZE = 100;

@Injectable()
export class SubscriptionExpirationService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: SubscriptionsRepository,
  ) {}

  /**
   * Expires all APPROVED subscriptions whose 72-hour selection window elapsed.
   * Each batch is its own transaction; row locks plus SKIP LOCKED make this
   * safe when more than one application instance runs the scheduled job.
   */
  async expireOverdue(): Promise<number> {
    let totalExpired = 0;

    while (true) {
      const batchCount = await this.db.transaction(
        { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
        async (transaction) => {
          const now = await this.repository.getDatabaseNow(transaction);
          const subscriptions = await this.repository.lockOverdueApproved(
            now,
            BATCH_SIZE,
            transaction,
          );

          for (const subscription of subscriptions) {
            SubscriptionTransitionPolicy.assertAllowed(
              subscription.status,
              SubscriptionStatus.EXPIRED,
            );

            const refundContext = {
              status: subscription.status,
              actor: 'SYSTEM' as const,
              reason: RefundReason.SELECTION_DEADLINE_EXPIRED,
              packagePrice: subscription.package_price_snapshot,
              approvedAt: subscription.admin_approved_at,
              now,
            };
            const refund = RefundStrategyFactory.create(refundContext).calculate(
              refundContext,
            );

            await this.repository.markExpired(
              subscription,
              {
                refundStatus: refund.status,
                refundAmount: refund.amount,
                refundReason: refund.reason,
                expiredAt: now,
              },
              transaction,
            );
          }

          return subscriptions.length;
        },
      );

      totalExpired += batchCount;
      if (batchCount < BATCH_SIZE) break;
    }

    return totalExpired;
  }
}
