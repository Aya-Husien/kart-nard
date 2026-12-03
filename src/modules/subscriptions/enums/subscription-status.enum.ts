export enum SubscriptionStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
}

export const BLOCKING_SUBSCRIPTION_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.PENDING,
  SubscriptionStatus.APPROVED,
  SubscriptionStatus.ACTIVE,
];

export const TERMINAL_SUBSCRIPTION_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.COMPLETED,
  SubscriptionStatus.REJECTED,
  SubscriptionStatus.CANCELLED,
  SubscriptionStatus.EXPIRED,
];


export enum RefundStatus {
  NOT_REQUIRED = 'NOT_REQUIRED',
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
}

export enum RefundReason {
  CUSTOMER_CANCELLATION = 'CUSTOMER_CANCELLATION',
  ADMIN_CANCELLATION = 'ADMIN_CANCELLATION',
  SELECTION_DEADLINE_EXPIRED = 'SELECTION_DEADLINE_EXPIRED',
}
