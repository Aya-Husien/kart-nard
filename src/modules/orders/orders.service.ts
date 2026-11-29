import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import type { OrderItemStatus } from '../order-items/enums/order-item-status.enum.js';
import type { CreateOrderDto } from './dto/create-order.dto.js';
import type { OrderQueryDto } from './dto/order-query.dto.js';
import { OrderStatus } from './enums/order-status.enum.js';
import { itemData, orderData, snapshot } from './mappers/order.mapper.js';
import { decimal } from './order-policy.js';
import { OrdersRepository } from './repositories/orders.repository.js';
import { OrderCouponService } from './services/order-coupon.service.js';
import { OrderInventoryService } from './services/order-inventory.service.js';
import { OrderPricingService } from './services/order-pricing.service.js';
import { OrderQueryService } from './services/order-query.service.js';
import { OrderStatusService } from './services/order-status.service.js';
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
  ) { }

  async create(userId: number, dto: CreateOrderDto) {
    validateCreate(dto);
    const addressSnapshot = snapshot(dto.address);

    return this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
      async (transaction) => {
        const games = await this.inventory.validateAvailability(
          userId,
          dto,
          transaction,
        );
        const { rows, total } = this.pricing.calculate(dto, games);
        const couponCode = dto.coupon_code;
        const coupon =
          couponCode === undefined || couponCode === null
            ? null
            : await this.coupons.apply(
              userId,
              couponCode,
              total,
              transaction,
            );

        const discount = coupon?.discount ?? 0n;
        const order = await this.repository.createOrder(
          {
            user_id: userId,
            address_id: null,
            address_snapshot: addressSnapshot,
            user_coupon_id: coupon?.id ?? null,
            order_type: dto.order_type,
            status: OrderStatus.PENDING,
            discount_amount: decimal(discount),
            total_amount: decimal(total - discount),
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

  findAll(query: OrderQueryDto, userId?: number) {
    return this.queries.findAll(query, userId);
  }

  findOne(id: number, userId?: number) {
    return this.queries.findOne(id, userId);
  }

  updateItemStatus(orderId: number, itemId: number, status: OrderItemStatus) {
    return this.statuses.updateItemStatus(orderId, itemId, status);
  }
}
