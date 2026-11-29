import {
  Body,
  Controller,
  Get,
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
} from '@nestjs/swagger';
import type { Request } from 'express';
import '../auth/session.types.js';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { CustomerOrdersGuard } from './guards/order-role.guard.js';
import { OrdersService } from './orders.service.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { OrderQueryDto } from './dto/order-query.dto.js';

@ApiTags('Orders')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@UseGuards(CustomerOrdersGuard)
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @ApiOperation({ summary: 'Create a rental or purchase order' })
  @ApiCreatedResponse({ type: ApiResponseDto })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  create(@Req() req: Request, @Body() dto: CreateOrderDto) {
    return this.orders.create(this.userId(req), dto);
  }

  @Get()
  @ApiOperation({ summary: 'List my orders' })
  @ApiOkResponse({ type: ApiResponseDto })
  findAll(@Req() req: Request, @Query() query: OrderQueryDto) {
    return this.orders.findAll(query, this.userId(req));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get my order details' })
  @ApiOkResponse({ type: ApiResponseDto })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  findOne(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.orders.findOne(id, this.userId(req));
  }

  private userId(req: Request): number {
    const userId = req.session?.userId;
    if (!userId) throw new UnauthorizedException();
    return userId;
  }
}
