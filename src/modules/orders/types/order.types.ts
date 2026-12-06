import type { OrderType } from '../enums/order-type.enum.js';
import type { OrderItemStatus } from '../../order-items/enums/order-item-status.enum.js';

export interface InventoryRow {
  id: number;
  stock_quantity: number;
  rented_quantity: number;
}

export interface GameRow extends InventoryRow {
  name: string;
  status: string;
  purchase_price: string;
  rental_price_per_day: string;
}

export interface CouponRow {
  id: number;
  status: string;
  applicable_to: string;
  discount_type: 'FIXED' | 'PERCENTAGE';
  discount_value: string;
  min_order_amount: string;
  usage_limit: number;
  valid_from: Date;
  valid_until: Date;
}

export interface UserCouponRow {
  id: number;
  coupon_id: number;
  is_used: boolean;
  expires_at: Date;
}

export interface RentalRow {
  id: number;
  order_item_id: number;
  start_date: Date;
  due_date: Date;
  actual_return_date: Date | null;
  created_at: Date;
}

export interface InspectionRow {
  good_quantity: number;
  damaged_quantity: number;
}

export interface PricedItem {
  game_id: number;
  quantity: number;
  item_type: OrderType;
  unit_price: string;
  rental_duration: number | null;
  requested_start_date: string | null;
  requested_end_date: string | null;
  subtotal: string;
  security_deposit_total: string;
  status: OrderItemStatus;
}

export interface AvailabilityRequest {
  game_id: number;
  start_date: string;
  end_date: string | null;
  exclude_item_id: number | null;
}

export interface AvailabilityRow {
  game_id: number;
  peak_reserved: string | number;
  active_quantity: string | number;
  dispatched_quantity: string | number;
}
