import { OrderStatus } from './enums/order-status.enum.js';
import { OrderItemStatus } from '../order-items/enums/order-item-status.enum.js';

const itemSteps = [
  OrderItemStatus.PENDING,
  OrderItemStatus.CONFIRMED,
  OrderItemStatus.PREPARING,
  OrderItemStatus.DELIVERING,
  OrderItemStatus.DELIVERED,
  OrderItemStatus.COMPLETED,
];
const orderSteps = [
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
  OrderStatus.DELIVERING,
  OrderStatus.DELIVERED,
  OrderStatus.COMPLETED,
];
export const pendingStatuses = itemSteps.slice(0, 4);
/** Item statuses from which an order may still be cancelled: nothing has left the shop. */
export const CUSTOMER_CANCELLABLE: readonly OrderItemStatus[] = [OrderItemStatus.PENDING];
export const ADMIN_CANCELLABLE: readonly OrderItemStatus[] = [
  OrderItemStatus.PENDING,
  OrderItemStatus.CONFIRMED,
  OrderItemStatus.PREPARING,
];
/** Steps an admin can move an item to (CANCELLED goes through the cancel route). */
export const ITEM_STEP_TARGETS = itemSteps.slice(1);

export function deriveOrderStatus(statuses: OrderItemStatus[]): OrderStatus {
  if (!statuses.length) throw new Error('Order has no items');
  // An order is cancelled as a whole, so its items are all CANCELLED together.
  if (statuses.every((s) => s === OrderItemStatus.CANCELLED)) return OrderStatus.CANCELLED;
  const index = Math.min(...statuses.map((s) => itemSteps.indexOf(s)));
  if (index < 0) throw new Error('Invalid item status');
  return orderSteps[index]!;
}

export function canTransition(
  from: OrderItemStatus,
  to: OrderItemStatus,
): boolean {
  const index = itemSteps.indexOf(from);
  return index >= 0 && itemSteps.indexOf(to) === index + 1;
}

// DECIMAL(12,2): use exact minor units internally, not floating-point arithmetic.
export const MAX_CENTS = 999999999999n;
export function cents(value: string | number): bigint {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) throw new Error('Invalid non-negative decimal amount');
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
}
export function decimal(value: bigint): string {
  if (value < 0n || value > MAX_CENTS)
    throw new RangeError('Amount exceeds DECIMAL(12,2)');
  return `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;
}
export function discountFor(
  total: bigint,
  type: 'FIXED' | 'PERCENTAGE',
  value: bigint,
): bigint {
  const discount = type === 'FIXED' ? value : (total * value + 5000n) / 10000n;
  return discount > total ? total : discount;
}
