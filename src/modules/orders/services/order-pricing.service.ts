import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderItemStatus } from '../../order-items/enums/order-item-status.enum.js';
import type { CreateOrderDto } from '../dto/create-order.dto.js';
import { OrderType } from '../enums/order-type.enum.js';
import { cents, decimal, MAX_CENTS } from '../order-policy.js';
import type { GameRow, PricedItem } from '../types/order.types.js';

@Injectable()
export class OrderPricingService {
  calculate(dto: CreateOrderDto, games: ReadonlyMap<number, GameRow>) {
    let total = 0n;
    const isRental = dto.order_type === OrderType.RENTAL;
    const rows: PricedItem[] = dto.items.map((input) => {
      const game = games.get(input.game_id);
      if (!game) throw new NotFoundException('Game not found');
      const duration = isRental ? input.rental_duration! : null;
      const price = cents(
        isRental ? game.rental_price_per_day : game.purchase_price,
      );
      const subtotal = price * BigInt(input.quantity) * BigInt(duration ?? 1);
      total += subtotal;
      if (subtotal > MAX_CENTS || total > MAX_CENTS) {
        throw new BadRequestException('Order amount exceeds supported range');
      }
      return {
        game_id: game.id,
        quantity: input.quantity,
        item_type: dto.order_type,
        unit_price: decimal(price),
        rental_duration: duration,
        requested_start_date: isRental ? input.requested_start_date! : null,
        requested_end_date: isRental ? input.requested_end_date! : null,
        subtotal: decimal(subtotal),
        status: OrderItemStatus.PENDING,
      };
    });
    return { rows, total };
  }
}
