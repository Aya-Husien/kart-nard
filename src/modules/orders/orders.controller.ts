import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import {
  ApiTags,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiConflictResponse,
  ApiOperation,
  ApiBody,
} from '@nestjs/swagger';

import type { Request } from 'express';

import '../auth/session.types.js';

import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { CustomerOrdersGuard } from './guards/order-role.guard.js';
import { OrdersService } from './orders.service.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { QuoteOrderDto } from './dto/quote-order.dto.js';
import { OrderQueryDto } from './dto/order-query.dto.js';
import { OrderType } from './enums/order-type.enum.js';

import {
  bookingToday,
  addDays,
  MAX_ADVANCE_DAYS,
  MAX_RENTAL_DAYS,
} from './booking/booking-date.policy.js';

// Dynamic dates for Swagger examples.
const today = bookingToday();

@ApiTags('Orders')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@UseGuards(CustomerOrdersGuard)
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) { }

  @Post('quote')
  @HttpCode(200)
  @ApiOperation({ summary: 'Quote order price without creating an order or consuming a coupon', description: 'Rental fee plus a refundable 25% deposit on each rental item before discount, minus rental discount. No delivery fee. Prices and availability are rechecked on creation.' })
  @ApiOkResponse({ description: 'Pricing breakdown', schema: { example: { order_type: 'RENTAL', items_subtotal: 45000, rental_fee: 45000, security_deposit_total: 11250, discount_amount: 0, total_amount: 56250, items: [{ game_id: 1, quantity: 1, unit_price: 15000, rental_duration: 3, subtotal: 45000, rental_fee: 45000, security_deposit_total: 11250, total_amount: 56250 }] } } })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  quote(@Req() req: Request, @Body() dto: QuoteOrderDto) {
    return this.orders.quote(this.userId(req), dto);
  }

  @Post()
  @ApiOperation({
    summary: 'Create a rental or purchase order',
    description: `
      Rental rules:
      - Each item has independent rental dates.
      - Start date must be within the next ${MAX_ADVANCE_DAYS} days.
      - Rental duration must be between 1 and ${MAX_RENTAL_DAYS} days.
      - Duration must match the difference between dates.
      - Availability is checked across the entire rental period.
      - Maximum 7 items per order.
      - Coupons are optional and available only for rentals.

      Purchase rules:
      - Rental dates and duration must not be provided.
      - Customer must have previously completed a rental
        of the requested game.
    `,
  })
  @ApiBody({
    type: CreateOrderDto,
    examples: {
      rentalSingle: {
        summary: 'Rental - Single game',
        value: {
          order_type: OrderType.RENTAL,
          address: 'Damascus, Al-Mazzeh, Building 12',
          coupon_code: null,
          items: [
            {
              game_id: 30,
              quantity: 1,
              requested_start_date: today,
              requested_end_date: addDays(today, 5),
              rental_duration: 5,
            },
          ],
        },
      },

      rentalMultiple: {
        summary: 'Rental - Multiple games with different dates',
        value: {
          order_type: OrderType.RENTAL,
          address: 'Damascus, Al-Mazzeh, Building 12',
          coupon_code: null,
          items: [
            {
              game_id: 30,
              quantity: 2,
              requested_start_date: addDays(today, 1),
              requested_end_date: addDays(today, 6),
              rental_duration: 5,
            },
            {
              game_id: 26,
              quantity: 1,
              requested_start_date: addDays(today, 3),
              requested_end_date: addDays(today, 13),
              rental_duration: 10,
            },
          ],
        },
      },

      rentalMaximum: {
        summary: 'Rental - Maximum allowed booking period',
        value: {
          order_type: OrderType.RENTAL,
          address: 'Damascus, Al-Mazzeh, Building 12',
          coupon_code: null,
          items: [
            {
              game_id: 30,
              quantity: 1,
              requested_start_date: addDays(
                today,
                MAX_ADVANCE_DAYS,
              ),
              requested_end_date: addDays(
                today,
                MAX_ADVANCE_DAYS + MAX_RENTAL_DAYS,
              ),
              rental_duration: MAX_RENTAL_DAYS,
            },
          ],
        },
      },

      rentalWithCoupon: {
        summary: 'Rental - With coupon',
        value: {
          order_type: OrderType.RENTAL,
          address: 'Damascus, Al-Mazzeh, Building 12',
          coupon_code: 'RENT10',
          items: [
            {
              game_id: 30,
              quantity: 1,
              requested_start_date: addDays(today, 1),
              requested_end_date: addDays(today, 8),
              rental_duration: 7,
            },
          ],
        },
      },

      purchase: {
        summary: 'Purchase - Without rental dates',
        value: {
          order_type: OrderType.PURCHASE,
          address: 'Damascus, Al-Mazzeh, Building 12',
          items: [
            {
              game_id: 30,
              quantity: 1,
            },
          ],
        },
      },

      invalidStartDate: {
        summary: 'Invalid - Start date after 7 days',
        value: {
          order_type: OrderType.RENTAL,
          address: 'Damascus, Al-Mazzeh',
          items: [
            {
              game_id: 30,
              quantity: 1,
              requested_start_date: addDays(today, 8),
              requested_end_date: addDays(today, 13),
              rental_duration: 5,
            },
          ],
        },
      },

      invalidDuration: {
        summary: 'Invalid - Duration exceeds 30 days',
        value: {
          order_type: OrderType.RENTAL,
          address: 'Damascus, Al-Mazzeh',
          items: [
            {
              game_id: 30,
              quantity: 1,
              requested_start_date: today,
              requested_end_date: addDays(today, 31),
              rental_duration: 31,
            },
          ],
        },
      },

      mismatchedDuration: {
        summary: 'Invalid - Duration does not match dates',
        value: {
          order_type: OrderType.RENTAL,
          address: 'Damascus, Al-Mazzeh',
          items: [
            {
              game_id: 30,
              quantity: 1,
              requested_start_date: today,
              requested_end_date: addDays(today, 5),
              rental_duration: 10,
            },
          ],
        },
      },
    },
  })
  @ApiCreatedResponse({ type: ApiResponseDto })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  create(@Req() req: Request, @Body() dto: CreateOrderDto) {
    return this.orders.create(this.userId(req), dto);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cancel my order',
    description:
      'Only while every item is still PENDING (before the shop confirms it). The order and its items become ' +
      'CANCELLED, a coupon used on it can be used again, and the response is the order details.',
  })
  @ApiOkResponse({ type: ApiResponseDto, description: 'The cancelled order (same shape as GET /orders/{id}), status CANCELLED' })
  @ApiNotFoundResponse({ type: ApiResponseDto, description: 'No such order (or not yours)' })
  @ApiConflictResponse({
    type: ApiResponseDto,
    description:
      'code: ORDER_NOT_CANCELLABLE (already confirmed), ORDER_ALREADY_CANCELLED, ' +
      'SUBSCRIPTION_ORDER_NOT_CANCELLABLE (cancel the subscription instead)',
  })
  cancel(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.orders.cancel(id, { userId: this.userId(req) });
  }

  @Get()
  @ApiOperation({ summary: 'List my orders' })
  @ApiOkResponse({ type: ApiResponseDto })
  findAll(
    @Req() req: Request,
    @Query() query: OrderQueryDto,
  ) {
    return this.orders.findAll(query, this.userId(req));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get my order details' })
  @ApiOkResponse({ type: ApiResponseDto })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  findOne(
    @Req() req: Request,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.orders.findOne(id, this.userId(req));
  }

  private userId(req: Request): number {
    const userId = req.session?.userId;

    if (!userId) {
      throw new UnauthorizedException();
    }

    return userId;
  }
}