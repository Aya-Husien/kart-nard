import { ApiProperty } from '@nestjs/swagger';
import {
  RefundReason,
  RefundStatus,
  SubscriptionStatus,
} from '../enums/subscription-status.enum.js';

/** Data returned after a customer/admin cancellation command. */
export class CancelSubscriptionResponseDto {
  @ApiProperty({ example: 125 })
  id!: number;

  @ApiProperty({ enum: SubscriptionStatus, example: SubscriptionStatus.CANCELLED })
  status!: SubscriptionStatus.CANCELLED;

  @ApiProperty({ type: String, format: 'date-time' })
  cancelled_at!: Date;

  @ApiProperty({ enum: RefundStatus, example: RefundStatus.PENDING })
  refund_status!: RefundStatus;

  @ApiProperty({ example: '450.00', description: 'Refund amount in the subscription currency.' })
  refund_amount!: string;

  @ApiProperty({ enum: RefundReason, example: RefundReason.CUSTOMER_CANCELLATION })
  refund_reason: RefundReason | null;
}
