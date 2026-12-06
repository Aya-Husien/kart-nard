import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AdminOrdersGuard, CustomerOrdersGuard } from '../orders/guards/order-role.guard.js';
import { AdminCafeApplicationsController } from './admin-cafe-applications.controller.js';
import { CafeApplicationsController } from './cafe-applications.controller.js';
import { CafeApplicationsRepository } from './cafe-applications.repository.js';
import { CafeApplicationsService } from './cafe-applications.service.js';
import { CafesModule } from '../cafe/cafes.module.js';
import { MediaModule } from '../media/media.module.js';

@Module({
  imports: [AuthModule, MediaModule, CafesModule],
  controllers: [CafeApplicationsController, AdminCafeApplicationsController],
  providers: [CafeApplicationsService, CafeApplicationsRepository, CustomerOrdersGuard, AdminOrdersGuard],
  exports: [CafeApplicationsService],
})
export class CafeApplicationsModule {}
