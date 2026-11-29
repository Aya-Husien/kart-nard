import { BadRequestException } from '@nestjs/common';
import type { CreateOrderDto } from '../dto/create-order.dto.js';
import { OrderType } from '../enums/order-type.enum.js';

export function validateId(id: number): void {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    throw new BadRequestException('Invalid ID');
  }
}

export function validateCreate(dto: CreateOrderDto): void {
  if (!Object.values(OrderType).includes(dto.order_type)) {
    throw new BadRequestException('Invalid order type');
  }
  if (
    !Array.isArray(dto.items) ||
    !dto.items.length ||
    dto.items.length > 7
  ) {
    throw new BadRequestException('Provide 1 to 7 items');
  }
  if (dto.order_type === OrderType.PURCHASE && dto.coupon_code !== undefined) {
    throw new BadRequestException('Coupons are allowed only for rentals');
  }

  const seen = new Set<number>();
  for (const item of dto.items) {
    validateId(item.game_id);
    validateId(item.quantity);
    if (seen.has(item.game_id)) {
      throw new BadRequestException('Duplicate game IDs are not allowed');
    }
    seen.add(item.game_id);
    if (dto.order_type === OrderType.RENTAL) {
      const duration = item.rental_duration;
      if (
        duration === undefined ||
        !Number.isInteger(duration) ||
        duration < 1 ||
        duration > 365
      ) {
        throw new BadRequestException(
          'Rental duration must be between 1 and 365 days',
        );
      }
    } else if (item.rental_duration !== undefined) {
      throw new BadRequestException(
        'Purchase items cannot have a rental duration',
      );
    }
  }
}
