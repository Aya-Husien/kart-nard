import type { Order, AddressSnapshot } from '../models/order.model.js';
import type { OrderItem } from '../../order-items/models/order-item.model.js';
import { OrderType } from '../enums/order-type.enum.js';
import type { RentalRow } from '../types/order.types.js';

export function snapshot(address: string): AddressSnapshot {
  return address.trim();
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
    discount_amount: Number(order.discount_amount),
    total_amount: Number(order.total_amount),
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
    total_amount: Number(order.total_amount),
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
    unit_price: Number(item.unit_price),
    ...(isRental ? {
      requested_start_date: item.requested_start_date,
      requested_end_date: item.requested_end_date,
      rental_duration: item.rental_duration,
    } : {}),
    subtotal: Number(item.subtotal),
    status: item.status,
    ...(isRental ? { rental } : {}),
  };
}
