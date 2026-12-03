import type {
  RefundReason,
  RefundStatus,
  SubscriptionStatus,
} from '../../enums/subscription-status.enum.js';

export type RefundActor = 'CUSTOMER' | 'ADMIN' | 'SYSTEM';

export interface RefundContext {
  status: SubscriptionStatus;
  actor: RefundActor;
  reason: RefundReason;
  packagePrice: string;
  approvedAt: Date | null;
  now: Date;
}

export interface RefundQuote {
  percentage: 0 | 90 | 100;
  amount: string;
  status: RefundStatus;
  reason: RefundReason;
}

export interface RefundStrategy {
  calculate(context: RefundContext): RefundQuote;
}
