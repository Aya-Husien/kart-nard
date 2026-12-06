import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  HttpCode,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiCookieAuth,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiConflictResponse,
  ApiOperation,
} from '@nestjs/swagger';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { AdminOrdersGuard } from './guards/order-role.guard.js';
import { OrdersService } from './orders.service.js';
import { OrderQueryDto } from './dto/order-query.dto.js';
import { UpdateItemStatusDto } from './dto/update-item-status.dto.js';

@ApiTags('Admin Orders')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@UseGuards(AdminOrdersGuard)
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @ApiOperation({ summary: 'List all orders' })
  @ApiOkResponse({ type: ApiResponseDto })
  findAll(@Query() query: OrderQueryDto) {
    return this.orders.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get order details' })
  @ApiOkResponse({ type: ApiResponseDto })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.orders.findOne(id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cancel an order before dispatch',
    description:
      'While every item is PENDING, CONFIRMED or PREPARING. The order and its items become CANCELLED and a used ' +
      'coupon is given back. Subscription orders are cancelled with their subscription.',
  })
  @ApiOkResponse({ type: ApiResponseDto, description: 'The cancelled order (same shape as GET /admin/orders/{id}), status CANCELLED' })
  @ApiNotFoundResponse({ type: ApiResponseDto, description: 'No such order' })
  @ApiConflictResponse({
    type: ApiResponseDto,
    description:
      'code: ORDER_NOT_CANCELLABLE (an item is already DELIVERING or later), ORDER_ALREADY_CANCELLED, ' +
      'SUBSCRIPTION_ORDER_NOT_CANCELLABLE (cancel the subscription instead)',
  })
  cancel(@Param('id', ParseIntPipe) id: number) {
    return this.orders.cancel(id, { admin: true });
  }

  @Patch(':orderId/items/:itemId/status')
  @ApiOperation({ summary: 'Update item status; DELIVERING means physical dispatch, DELIVERED means actual receipt' })
  @ApiOkResponse({ type: ApiResponseDto })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  updateItemStatus(
    @Param('orderId', ParseIntPipe) orderId: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Body() dto: UpdateItemStatusDto,
  ) {
    return this.orders.updateItemStatus(orderId, itemId, dto.status);
  }
}
