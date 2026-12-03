import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AdminOrdersGuard, CustomerOrdersGuard } from '../orders/guards/order-role.guard.js';
import { AdminCouponsController, CouponsController } from './coupons.controller.js';
import { CouponsRepository } from './coupons.repository.js';
import { CouponsService } from './coupons.service.js';

@Module({
  imports: [AuthModule],
  controllers: [CouponsController, AdminCouponsController],
  providers: [CouponsRepository, CouponsService, CustomerOrdersGuard, AdminOrdersGuard],
})
export class CouponsModule {}
