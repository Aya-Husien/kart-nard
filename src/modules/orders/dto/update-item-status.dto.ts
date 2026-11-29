import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { OrderItemStatus } from '../../order-items/enums/order-item-status.enum.js';

export class UpdateItemStatusDto {
  @ApiProperty({ enum: OrderItemStatus, example: OrderItemStatus.CONFIRMED })
  @IsEnum(OrderItemStatus)
  status!: OrderItemStatus;
}
