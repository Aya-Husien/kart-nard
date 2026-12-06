import { ApiProperty } from '@nestjs/swagger';

export class SubscriptionRefundCompletedDto {
  @ApiProperty({ example: 42 })
  id!: number;

  @ApiProperty({ example: 'COMPLETED', enum: ['COMPLETED'] })
  refund_status!: 'COMPLETED';

  @ApiProperty({ example: '50000.00' })
  refund_amount!: string;

  @ApiProperty({ example: '2026-12-05T10:00:00.000Z', format: 'date-time' })
  refunded_at!: Date;
}
