import { ConflictException, ForbiddenException } from '@nestjs/common';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';

export interface SelectionEditContext {
  status: SubscriptionStatus;
  scheduledDeliveryAt: Date;
  now: Date;
  orderStatus: string;
  itemStatuses: string[];
}

export class SubscriptionGameSelectionPolicy {
  static assertCanFinalize(status: SubscriptionStatus, deadline: Date | null, now: Date): void {
    if (status !== SubscriptionStatus.APPROVED) {
      throw new ConflictException({ code: 'SUBSCRIPTION_NOT_SELECTABLE', message: 'Games can only be finalized for an APPROVED subscription' });
    }
    if (!deadline || now.getTime() > deadline.getTime()) {
      throw new ConflictException({ code: 'SELECTION_DEADLINE_PASSED', message: 'The 72-hour game selection deadline has passed' });
    }
  }

  static assertCanEdit(context: SelectionEditContext): void {
    if (context.status !== SubscriptionStatus.ACTIVE) {
      throw new ConflictException({ code: 'SUBSCRIPTION_NOT_ACTIVE', message: 'Only an ACTIVE subscription can have its weekly selection changed' });
    }
    if (context.scheduledDeliveryAt.getTime() - context.now.getTime() <= 24 * 60 * 60 * 1000) {
      throw new ConflictException({ code: 'WEEK_EDIT_DEADLINE_PASSED', message: 'Games can only be changed more than 24 hours before delivery' });
    }
    if (context.orderStatus === 'DELIVERING' || context.itemStatuses.includes('DELIVERING')) {
      throw new ConflictException({ code: 'DISPATCH_ALREADY_STARTED', message: 'Games cannot be changed after dispatch has started' });
    }
    if (context.orderStatus === 'DELIVERED' || context.orderStatus === 'COMPLETED' || context.itemStatuses.some((s) => ['DELIVERED', 'COMPLETED'].includes(s))) {
      throw new ConflictException({ code: 'WEEK_ALREADY_DELIVERED', message: 'Games cannot be changed after delivery' });
    }
    if (!['PENDING', 'CONFIRMED', 'PROCESSING'].includes(context.orderStatus)) {
      throw new ForbiddenException('The order is not in an editable state');
    }
  }
}
