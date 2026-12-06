import type { Order, AddressSnapshot } from '../models/order.model.js';
import type { OrderItem } from '../../order-items/models/order-item.model.js';
import { OrderType } from '../enums/order-type.enum.js';
import type { RentalRow, PricedItem } from '../types/order.types.js';
import { cents } from '../order-policy.js';

export function snapshot(address: string): AddressSnapshot {
  return address.trim();
}

export function pricingData(orderType: OrderType, subtotal: bigint, deposit: bigint, discount: bigint) {
  return {
    items_subtotal: Number(subtotal) / 100,
    rental_fee: orderType === OrderType.RENTAL ? Number(subtotal) / 100 : 0,
    security_deposit_total: Number(deposit) / 100,
    discount_amount: Number(discount) / 100,
    total_amount: Number(subtotal + deposit - discount) / 100,
  };
}

function storedPricing(order: Order) {
  const deposit = cents(order.security_deposit_total);
  const discount = cents(order.discount_amount);
  const total = cents(order.total_amount);
  // Historical orders retain their original totals and a zero deposit.
  return pricingData(order.order_type, total - deposit + discount, deposit, discount);
}

export function itemPricing(item: Pick<PricedItem, 'item_type' | 'unit_price' | 'subtotal' | 'security_deposit_total'>) {
  const subtotal = cents(item.subtotal);
  const deposit = cents(item.security_deposit_total);
  return {
    unit_price: Number(item.unit_price),
    subtotal: Number(item.subtotal),
    rental_fee: item.item_type === OrderType.RENTAL ? Number(item.subtotal) : 0,
    security_deposit_total: Number(item.security_deposit_total),
    total_amount: Number(subtotal + deposit) / 100,
  };
}

export function orderData(order: Order) {
  return {
    id: order.id,
    user_id: order.user_id,
    address_id: order.address_id,
    address_snapshot: order.address_snapshot,
    user_coupon_id: order.user_coupon_id,
    subscription_id: order.subscription_id,
    week_number: order.week_number,
    scheduled_delivery_at: order.scheduled_delivery_at,
    order_type: order.order_type,
    status: order.status,
    ...storedPricing(order),
    created_at: order.created_at,
    updated_at: order.updated_at,
  };
}

export function orderSummary(order: Order, admin: boolean) {
  return {
    id: order.id,
    ...(admin ? { user_id: order.user_id } : {}),
    subscription_id: order.subscription_id,
    week_number: order.week_number,
    scheduled_delivery_at: order.scheduled_delivery_at,
    order_type: order.order_type,
    status: order.status,
    ...storedPricing(order),
    created_at: order.created_at,
  };
}

export function itemData(
  item: OrderItem,
  name: string | null,
  rental: RentalRow | null,
) {
  const isRental = item.item_type === OrderType.RENTAL;
  return {
    id: item.id,
    game_id: item.game_id,
    game_name: name,
    quantity: item.quantity,
    item_type: item.item_type,
    ...itemPricing(item),
    ...(isRental ? {
      requested_start_date: item.requested_start_date,
      requested_end_date: item.requested_end_date,
      rental_duration: item.rental_duration,
    } : {}),
    status: item.status,
    ...(isRental ? { rental } : {}),
  };
}
