import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { OrderStatus } from '../enums/order-status.enum.js';
import { ADMIN_CANCELLABLE, CUSTOMER_CANCELLABLE } from '../order-policy.js';
import { OrdersRepository } from '../repositories/orders.repository.js';
import { validateId } from '../validators/order.validator.js';
import { OrderQueryService } from './order-query.service.js';

/** Who cancels: the customer (only their own order) or an admin (any order). */
export type CancelActor = { userId: number } | { admin: true };

@Injectable()
export class OrderCancelService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: OrdersRepository,
    private readonly queries: OrderQueryService,
  ) { }

  /**
   * Cancels a whole order before anything leaves the shop. A customer can cancel only while
   * every item is PENDING; an admin also while CONFIRMED or PREPARING. Nothing was taken from
   * stock yet at those steps (stock moves on DELIVERING/DELIVERED), so only statuses change,
   * and a used coupon is given back. Subscription orders follow their subscription instead.
   */
  async cancel(orderId: number, actor: CancelActor) {
    validateId(orderId);
    const userId = 'userId' in actor ? actor.userId : undefined;
    await this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
      async (transaction) => {
        const order = await this.repository.lockOrder(orderId, transaction);
        // Someone else's order looks the same as a missing one.
        if (!order || (userId !== undefined && order.user_id !== userId)) {
          throw new NotFoundException('Order not found');
        }
        if (order.subscription_id != null) {
          throw new ConflictException({
            code: 'SUBSCRIPTION_ORDER_NOT_CANCELLABLE',
            message: 'A subscription order is cancelled with its subscription',
          });
        }
        if (order.status === OrderStatus.CANCELLED) {
          throw new ConflictException({ code: 'ORDER_ALREADY_CANCELLED', message: 'Order is already cancelled' });
        }
        const allowed = userId !== undefined ? CUSTOMER_CANCELLABLE : ADMIN_CANCELLABLE;
        const items = await this.repository.lockItems(orderId, transaction);
        if (!items.length || items.some((item) => !allowed.includes(item.status))) {
          throw new ConflictException({
            code: 'ORDER_NOT_CANCELLABLE',
            message: userId !== undefined
              ? 'Order can no longer be cancelled; it was already confirmed'
              : 'Order can no longer be cancelled; it was already dispatched',
          });
        }
        await this.repository.cancelOrder(orderId, transaction);
        if (order.user_coupon_id != null) {
          await this.repository.releaseCoupon(order.user_coupon_id, transaction);
        }
      },
    );
    const detail = await this.queries.findOne(orderId, userId);
    return { ...detail, message: 'Order cancelled' };
  }
}
