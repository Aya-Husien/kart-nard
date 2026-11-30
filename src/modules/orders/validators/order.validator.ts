import { BadRequestException } from '@nestjs/common';
import type { CreateOrderDto } from '../dto/create-order.dto.js';
import { OrderType } from '../enums/order-type.enum.js';
import { bookingToday, MAX_ORDER_ITEMS, rentalWindowError } from '../booking/booking-date.policy.js';

export function validateId(id: number): void {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    throw new BadRequestException('Invalid ID');
  }
}

export function validateCreate(dto: CreateOrderDto, today = bookingToday()): void {
  if (!Object.values(OrderType).includes(dto.order_type)) throw new BadRequestException('Invalid order type');
  if (!Array.isArray(dto.items) || dto.items.length < 1 || dto.items.length > MAX_ORDER_ITEMS) {
    throw new BadRequestException(`Provide 1 to ${MAX_ORDER_ITEMS} items`);
  }
  if (dto.order_type === OrderType.PURCHASE && dto.coupon_code != null) {
    throw new BadRequestException('Coupons are allowed only for rentals');
  }
  const seen = new Set<number>();
  for (const item of dto.items) {
    validateId(item.game_id);
    validateId(item.quantity);
    if (seen.has(item.game_id)) throw new BadRequestException('Duplicate game IDs are not allowed');
    seen.add(item.game_id);
    if (dto.order_type === OrderType.RENTAL) {
      const error = rentalWindowError(item.requested_start_date, item.requested_end_date, item.rental_duration, today);
      if (error) throw new BadRequestException(`Game ${item.game_id}: ${error}`);
    } else if (item.rental_duration !== undefined || item.requested_start_date !== undefined || item.requested_end_date !== undefined) {
      throw new BadRequestException('Purchase items cannot have rental dates or duration');
    }
  }
}
