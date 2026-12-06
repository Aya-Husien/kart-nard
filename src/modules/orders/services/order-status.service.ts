import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { OrderItemStatus } from '../../order-items/enums/order-item-status.enum.js';
import { OrderType } from '../enums/order-type.enum.js';
import { SubscriptionStatus } from '../../subscriptions/enums/subscription-status.enum.js';
import { SubscriptionCompletionService } from '../../subscriptions/services/subscription-completion.service.js';
import type { Subscription } from '../../subscriptions/models/subscription.model.js';
import { SubscriptionsRepository } from '../../subscriptions/repositries/subscriptions.repository.js';
import { deriveOrderStatus, pendingStatuses } from '../order-policy.js';
import { OrdersRepository } from '../repositories/orders.repository.js';
import { validateId } from '../validators/order.validator.js';
import { OrderInventoryService } from './order-inventory.service.js';
import { ReminderService } from '../../rental-reminders/reminder.service.js';

@Injectable()
export class OrderStatusService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: OrdersRepository,
    private readonly inventory: OrderInventoryService,
    private readonly subscriptions: SubscriptionsRepository,
    private readonly subscriptionCompletion: SubscriptionCompletionService,
    private readonly reminders: ReminderService,
  ) { }

  async updateItemStatus(
    orderId: number,
    itemId: number,
    status: OrderItemStatus,
  ) {
    validateId(orderId);
    validateId(itemId);

    return this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
      async (transaction) => {
        // A subscription row is the serialization point shared with cancellation.
        // Always lock it before the order row to keep one global lock order:
        // Subscription -> Order -> OrderItem.
        const subscriptionId = await this.subscriptions.findOrderSubscriptionId(
          orderId,
          transaction,
        );

        let lockedSubscription: Subscription | null = null;
        if (subscriptionId !== null) {
          const subscription = await this.subscriptions.lockById(
            subscriptionId,
            transaction,
          );

          if (!subscription) {
            throw new NotFoundException('Subscription linked to order not found');
          }

          if (subscription.status !== SubscriptionStatus.ACTIVE) {
            throw new ConflictException(
              'Orders can only progress while their subscription is ACTIVE',
            );
          }
          lockedSubscription = subscription;
        }

        const order = await this.repository.lockOrder(orderId, transaction);

        if (!order) {
          throw new NotFoundException('Order not found');
        }

        const item = await this.repository.lockItem(
          orderId,
          itemId,
          transaction,
        );

        if (!item) {
          throw new NotFoundException('Order item not found');
        }

        if (item.status === status) {
          return {
            message: 'Order item status unchanged',
            id: item.id,
            status,
            order_status: order.status,
          };
        }

        const wasPending = pendingStatuses.includes(item.status);
        const willBePending = pendingStatuses.includes(status);

        // Prevent reversing inventory operations.
        if (
          (!wasPending && willBePending) ||
          item.status === OrderItemStatus.COMPLETED
        ) {
          throw new ConflictException(
            'Cannot reverse a delivered or completed item',
          );
        }

        // DELIVERING represents a physical dispatch, not just a label. Releasing this
        // allocation requires a dedicated warehouse-return flow (not implemented here).
        if (item.status === OrderItemStatus.DELIVERING && willBePending) {
          throw new ConflictException('Cannot reverse a dispatched item without a confirmed warehouse return');
        }

        // A rental cannot complete without a prior physical handover.
        if (wasPending && status === OrderItemStatus.COMPLETED && item.item_type === OrderType.RENTAL) {
          throw new ConflictException('Rental must be delivered and returned before completion');
        }
        if (status === OrderItemStatus.DELIVERING) {
          await this.inventory.validateDispatch(item, transaction);
        }

        // Delivery operations must run even when skipping statuses.
        if (wasPending && !willBePending) {
          await this.inventory.deliver(item, transaction);
        }

        // Rental completion requires return and inspection.
        if (
          status === OrderItemStatus.COMPLETED &&
          item.item_type === OrderType.RENTAL
        ) {
          await this.inventory.completeRental(item, transaction);
        }

        await this.repository.updateItem(
          item,
          status,
          transaction,
        );

        if (status === OrderItemStatus.DELIVERING) {
          await this.reminders.onDelivering(item.id, transaction);
        }

        const orderStatus = deriveOrderStatus(
          await this.repository.itemStatuses(orderId, transaction),
        );

        if (order.status !== orderStatus) {
          await this.repository.updateOrder(
            order,
            orderStatus,
            transaction,
          );
        }

        // The subscription row is already locked above, as the completion service requires.
        // It only completes when all four weekly orders have every item COMPLETED.
        if (lockedSubscription && status === OrderItemStatus.COMPLETED) {
          await this.subscriptionCompletion.completeIfAllWeeklyItemsCompleted(
            lockedSubscription,
            transaction,
          );
        }

        return {
          message: 'Order item status updated successfully',
          id: item.id,
          status,
          order_status: orderStatus,
        };
      },
    );
  }
}
