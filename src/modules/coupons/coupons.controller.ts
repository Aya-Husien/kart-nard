import {
  Controller, Get, Patch, Param, ParseIntPipe, Query, Req,
  UnauthorizedException, UseGuards, UsePipes, ValidationPipe,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import '../auth/session.types.js';
import { AdminOrdersGuard, CustomerOrdersGuard } from '../orders/guards/order-role.guard.js';
import { validateId } from '../orders/validators/order.validator.js';
import { AdminCouponsQueryDto, CouponsQueryDto } from './coupons-query.dto.js';
import { CouponsService } from './coupons.service.js';

@ApiTags('Coupons')
@ApiCookieAuth()
@UseGuards(CustomerOrdersGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@Controller('coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get('me')
  @ApiOperation({ summary: 'List my assigned coupons' })
  findMine(@Req() req: Request, @Query() query: CouponsQueryDto) {
    const userId = req.session?.userId;
    if (!userId) throw new UnauthorizedException();
    return this.coupons.findMine(userId, query);
  }
}

@ApiTags('Admin Coupons')
@ApiCookieAuth()
@UseGuards(AdminOrdersGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@Controller('admin/coupons')
export class AdminCouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  @ApiOperation({ summary: 'List issued coupons, optionally by customer and status' })
  findAll(@Query() query: AdminCouponsQueryDto) {
    return this.coupons.findAll(query);
  }

  @Patch(':couponId/deactivate')
  @ApiOperation({ summary: 'Deactivate an automatically issued loyalty coupon' })
  deactivate(@Param('couponId', ParseIntPipe) couponId: number) {
    validateId(couponId);
    return this.coupons.deactivate(couponId);
  }
}
