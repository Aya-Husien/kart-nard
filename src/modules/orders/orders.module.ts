import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { AuthModule } from '../auth/auth.module.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { OrderItem } from '../order-items/models/order-item.model.js';
import { Order } from './models/order.model.js';
import { OrdersController } from './orders.controller.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { OrdersService } from './orders.service.js';
import {
  CustomerOrdersGuard,
  AdminOrdersGuard,
} from './guards/order-role.guard.js';
import { OrdersRepository } from './repositories/orders.repository.js';
import { OrderCouponService } from './services/order-coupon.service.js';
import { OrderInventoryService } from './services/order-inventory.service.js';
import { OrderPricingService } from './services/order-pricing.service.js';
import { OrderQueryService } from './services/order-query.service.js';
import { OrderStatusService } from './services/order-status.service.js';

@Module({
  imports: [AuthModule, SubscriptionsModule, SequelizeModule.forFeature([Order, OrderItem])],
  controllers: [OrdersController, AdminOrdersController],
  providers: [
    OrdersService,
    OrdersRepository,
    OrderCouponService,
    OrderInventoryService,
    OrderPricingService,
    OrderQueryService,
    OrderStatusService,
    CustomerOrdersGuard,
    AdminOrdersGuard,
  ],
  exports: [OrdersService],
})
export class OrdersModule {}
