import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import {
  RefundReason,
  RefundStatus,
  SubscriptionStatus,
} from '../enums/subscription-status.enum.js';
import { SubscriptionCancellationPolicy } from '../policies/subscription-cancellation.policy.js';
import { SubscriptionTransitionPolicy } from '../policies/subscription-transition.policy.js';
import { RefundStrategyFactory } from '../policies/refunds/refund-strategy.factory.js';
import type { RefundActor } from '../policies/refunds/refund.types.js';
import { SubscriptionsRepository } from '../repositries/subscriptions.repository.js';

@Injectable()
export class SubscriptionCancellationService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: SubscriptionsRepository,
  ) {}

  cancelByCustomer(subscriptionId: number, customerId: number) {
    return this.cancel(subscriptionId, 'CUSTOMER', customerId);
  }

  cancelByAdmin(subscriptionId: number, adminId: number) {
    return this.cancel(subscriptionId, 'ADMIN', adminId);
  }

  private async cancel(
    subscriptionId: number,
    actor: Exclude<RefundActor, 'SYSTEM'>,
    actorId: number,
  ) {
    return this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
      async (transaction) => {
        // Shared lock order: Subscription -> Orders (ascending ID) -> OrderItems.
        const subscription = await this.repository.lockById(
          subscriptionId,
          transaction,
        );

        if (!subscription) {
          throw new NotFoundException('Subscription not found');
        }

        if (actor === 'CUSTOMER' && subscription.user_id !== actorId) {
          throw new ForbiddenException(
            'Subscription does not belong to this customer',
          );
        }

        // PENDING subscriptions cannot have weekly orders: order creation
        // happens only after approval and game finalization. Avoid locking the
        // orders table for this early withdrawal path.
        const orders =
          subscription.status === SubscriptionStatus.PENDING
            ? []
            : await this.repository.lockOrdersForCancellation(
                subscription.id,
                transaction,
              );
        const hasOrderInDeliveringStatus = orders.some(
          (order) => order.has_dispatch_started,
        );
        const hasActuallyDeliveredAnyItem = orders.some(
          (order) => order.has_delivered_item,
        );
        // Use PostgreSQL wall-clock time after all required locks are acquired.
        const now = await this.repository.getDatabaseNow(transaction);

        SubscriptionCancellationPolicy.assertAllowed({
          status: subscription.status,
          actor,
          hasOrderInDeliveringStatus,
          hasActuallyDeliveredAnyItem,
          selectionDeadlineAt: subscription.selection_deadline_at,
          now,
        });
        SubscriptionTransitionPolicy.assertAllowed(
          subscription.status,
          SubscriptionStatus.CANCELLED,
        );

        // PENDING means the admin has not approved the request and no
        // payment has been confirmed. Do not invoke a refund strategy here.
        const refund =
          subscription.status === SubscriptionStatus.PENDING
            ? {
                status: RefundStatus.NOT_REQUIRED,
                amount: '0.00',
                reason: null,
              }
            : (() => {
                const reason =
                  actor === 'ADMIN'
                    ? RefundReason.ADMIN_CANCELLATION
                    : RefundReason.CUSTOMER_CANCELLATION;
                const refundContext = {
                  status: subscription.status,
                  actor,
                  reason,
                  packagePrice: subscription.package_price_snapshot,
                  approvedAt: subscription.admin_approved_at,
                  now,
                };
                return RefundStrategyFactory.create(refundContext).calculate(
                  refundContext,
                );
              })();

        await this.repository.cancel(
          subscription,
          {
            handledBy: actor === 'ADMIN' ? actorId : null,
            cancelledAt: now,
            refundStatus: refund.status,
            refundAmount: refund.amount,
            refundReason: refund.reason,
          },
          transaction,
        );

        return {
          id: subscription.id,
          status: SubscriptionStatus.CANCELLED as const,
          cancelled_at: now,
          refund_status: refund.status,
          refund_amount: refund.amount,
          refund_reason: refund.reason,
        };
      },
    );
  }
}
