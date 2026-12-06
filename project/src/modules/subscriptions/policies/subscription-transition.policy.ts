import { ConflictException } from '@nestjs/common';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';

const transitions: Readonly<Record<SubscriptionStatus, readonly SubscriptionStatus[]>> = {
  [SubscriptionStatus.PENDING]: [SubscriptionStatus.APPROVED, SubscriptionStatus.REJECTED, SubscriptionStatus.CANCELLED],
  [SubscriptionStatus.APPROVED]: [SubscriptionStatus.ACTIVE, SubscriptionStatus.CANCELLED, SubscriptionStatus.EXPIRED],
  [SubscriptionStatus.ACTIVE]: [SubscriptionStatus.COMPLETED, SubscriptionStatus.CANCELLED],
  [SubscriptionStatus.COMPLETED]: [],
  [SubscriptionStatus.REJECTED]: [],
  [SubscriptionStatus.CANCELLED]: [],
  [SubscriptionStatus.EXPIRED]: [],
};

export class SubscriptionTransitionPolicy {
  static assertAllowed(from: SubscriptionStatus, to: SubscriptionStatus): void {
    if (!transitions[from].includes(to)) {
      throw new ConflictException(`Subscription cannot transition from ${from} to ${to}`);
    }
  }
}
