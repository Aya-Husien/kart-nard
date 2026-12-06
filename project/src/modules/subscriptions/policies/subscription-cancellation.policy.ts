import { ConflictException, ForbiddenException } from '@nestjs/common';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';
import type { RefundActor } from './refunds/refund.types.js';

export interface CancellationContext {
  status: SubscriptionStatus;
  actor: RefundActor;
  /** At least one weekly order has reached the dispatch state. */
  hasOrderInDeliveringStatus: boolean;
  /** At least one order item has been physically handed to the customer. */
  hasActuallyDeliveredAnyItem: boolean;
  selectionDeadlineAt: Date | null;
  now: Date;
}

export class SubscriptionCancellationPolicy {
  static assertAllowed(context: CancellationContext): void {
    const {
      status,
      actor,
      hasOrderInDeliveringStatus,
      hasActuallyDeliveredAnyItem,
      selectionDeadlineAt,
      now,
    } = context;

    if (actor === 'SYSTEM') {
      throw new ForbiddenException(
        'System expiry must use the expiration transition',
      );
    }

    // A customer may withdraw a request at any time while it is still
    // waiting for the admin decision. No payment/refund exists in PENDING.
    // Admins should reject pending requests, not cancel them.
    if (status === SubscriptionStatus.PENDING) {
      if (actor !== 'CUSTOMER') {
        throw new ConflictException(
          'A pending subscription can only be cancelled by its customer',
        );
      }
      return;
    }

    if (
      status !== SubscriptionStatus.APPROVED &&
      status !== SubscriptionStatus.ACTIVE
    ) {
      throw new ConflictException(
        `Subscription in ${status} status cannot be cancelled`,
      );
    }

    // Dispatch is the cancellation cutoff, even if the games have not reached
    // the customer yet. Check this before the actual-handover condition so the
    // API can return a precise and stable business error.
    if (hasOrderInDeliveringStatus) {
      throw new ConflictException(
        'Cancellation is not allowed after a subscription order enters DELIVERING',
      );
    }

    if (hasActuallyDeliveredAnyItem) {
      throw new ConflictException(
        'Cancellation is not allowed after the first actual delivery',
      );
    }

    if (
      status === SubscriptionStatus.APPROVED &&
      (!selectionDeadlineAt || now >= selectionDeadlineAt)
    ) {
      throw new ConflictException(
        'The game selection deadline has expired',
      );
    }
  }
}
