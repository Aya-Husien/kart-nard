import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { OrderItemStatus } from '../../order-items/enums/order-item-status.enum.js';
import { ITEM_STEP_TARGETS } from '../order-policy.js';

export class UpdateItemStatusDto {
  @ApiProperty({
    enum: ITEM_STEP_TARGETS,
    example: OrderItemStatus.CONFIRMED,
    description: 'The next step only. To cancel, use POST /admin/orders/{id}/cancel.',
  })
  @IsIn(ITEM_STEP_TARGETS)
  status!: OrderItemStatus;
}
