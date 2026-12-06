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
import { OrderCancelService } from './services/order-cancel.service.js';
import { AdminReturnInspectionsController } from './return-inspections/admin-return-inspections.controller.js';
import { ReturnInspectionService } from './return-inspections/return-inspection.service.js';
import { RentalRemindersModule } from '../rental-reminders/rental-reminders.module.js';

@Module({
  imports: [
    AuthModule,
    SubscriptionsModule,
    SequelizeModule.forFeature([Order, OrderItem]),
    RentalRemindersModule,
  ],
  controllers: [
    OrdersController,
    AdminOrdersController,
    AdminReturnInspectionsController,
  ],
  providers: [
    OrdersService,
    OrdersRepository,
    OrderCouponService,
    OrderInventoryService,
    OrderPricingService,
    OrderQueryService,
    OrderStatusService,
    OrderCancelService,
    CustomerOrdersGuard,
    AdminOrdersGuard,
    ReturnInspectionService,
  ],
  exports: [OrdersService, OrderInventoryService, OrderPricingService, OrderCouponService],
})
export class OrdersModule { }