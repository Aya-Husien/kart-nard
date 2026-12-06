import { ConflictException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import type { OrderItemStatus } from '../order-items/enums/order-item-status.enum.js';
import type { CreateOrderDto } from './dto/create-order.dto.js';
import type { QuoteOrderDto } from './dto/quote-order.dto.js';
import type { OrderQueryDto } from './dto/order-query.dto.js';
import { OrderStatus } from './enums/order-status.enum.js';
import { itemData, itemPricing, orderData, pricingData, snapshot } from './mappers/order.mapper.js';
import { cents, decimal } from './order-policy.js';
import { OrdersRepository } from './repositories/orders.repository.js';
import { OrderCouponService } from './services/order-coupon.service.js';
import { OrderInventoryService } from './services/order-inventory.service.js';
import { OrderPricingService } from './services/order-pricing.service.js';
import { OrderQueryService } from './services/order-query.service.js';
import { OrderStatusService } from './services/order-status.service.js';
import { type CancelActor, OrderCancelService } from './services/order-cancel.service.js';
import { validateCreate } from './validators/order.validator.js';

@Injectable()
export class OrdersService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: OrdersRepository,
    private readonly inventory: OrderInventoryService,
    private readonly pricing: OrderPricingService,
    private readonly coupons: OrderCouponService,
    private readonly queries: OrderQueryService,
    private readonly statuses: OrderStatusService,
    private readonly cancellation: OrderCancelService,
  ) { }

  async create(userId: number, dto: CreateOrderDto) {
    validateCreate(dto);
    const addressSnapshot = snapshot(dto.address);

    return this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
      async (transaction) => {
        const { games, rows, total, depositTotal, coupon, discount } = await this.prepare(userId, dto, transaction, true);
        const payable = total + depositTotal - discount;
        if (dto.expected_total_amount !== undefined && cents(dto.expected_total_amount) !== payable) {
          throw new ConflictException({ code: 'ORDER_PRICE_CHANGED', message: 'Order price changed. Request a new quote.', ...pricingData(dto.order_type, total, depositTotal, discount) });
        }
        const order = await this.repository.createOrder(
          {
            user_id: userId,
            address_id: null,
            address_snapshot: addressSnapshot,
            user_coupon_id: coupon?.id ?? null,
            order_type: dto.order_type,
            status: OrderStatus.PENDING,
            discount_amount: decimal(discount),
            security_deposit_total: decimal(depositTotal),
            total_amount: decimal(payable),
          },
          transaction,
        );
        const items = await this.repository.createItems(
          order.id,
          rows,
          transaction,
        );
        return {
          message: 'Order created successfully',
          ...orderData(order),
          items: items.map((item) =>
            itemData(item, games.get(item.game_id)!.name, null),
          ),
        };
      },
    );
  }

  // Quote is read-only, consistent at one database snapshot, and never redeems a coupon.
  async quote(userId: number, dto: QuoteOrderDto) {
    validateCreate(dto);
    return this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ },
      async (transaction) => {
        const { games, rows, total, depositTotal, discount } = await this.prepare(userId, dto, transaction, false);
        return {
          order_type: dto.order_type,
          ...pricingData(dto.order_type, total, depositTotal, discount),
          items: rows.map((row) => ({
            game_id: row.game_id, game_name: games.get(row.game_id)?.name ?? null,
            quantity: row.quantity, item_type: row.item_type,
            rental_duration: row.rental_duration, requested_start_date: row.requested_start_date,
            requested_end_date: row.requested_end_date,
            ...itemPricing(row),
          })),
        };
      },
    );
  }

  private async prepare(userId: number, dto: QuoteOrderDto, transaction: Transaction, consume: boolean) {
    const games = await this.inventory.validateAvailability(userId, dto, transaction, consume);
    const { rows, total, depositTotal } = this.pricing.calculate(dto, games);
    const coupon = dto.coupon_code == null ? null : await this.coupons.apply(userId, dto.coupon_code, total, transaction, consume);
    return { games, rows, total, depositTotal, coupon, discount: coupon?.discount ?? 0n };
  }

  findAll(query: OrderQueryDto, userId?: number) {
    return this.queries.findAll(query, userId);
  }

  findOne(id: number, userId?: number) {
    return this.queries.findOne(id, userId);
  }

  cancel(orderId: number, actor: CancelActor) {
    return this.cancellation.cancel(orderId, actor);
  }

  updateItemStatus(orderId: number, itemId: number, status: OrderItemStatus) {
    return this.statuses.updateItemStatus(orderId, itemId, status);
  }
}
