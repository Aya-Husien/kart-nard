export enum OrderStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  PROCESSING = 'PROCESSING',
  DELIVERING = 'DELIVERING',
  DELIVERED = 'DELIVERED',
  COMPLETED = 'COMPLETED',
  /** Cancelled before dispatch (by the customer while PENDING, or by an admin). Final. */
  CANCELLED = 'CANCELLED',
}
