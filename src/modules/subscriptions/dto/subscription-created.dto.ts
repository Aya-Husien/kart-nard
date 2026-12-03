import { ApiProperty } from '@nestjs/swagger';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';

export class SubscriptionCreatedDto {
  @ApiProperty() id!: number;
  @ApiProperty() user_id!: number;
  @ApiProperty() package_id!: number;
  @ApiProperty({ nullable: true }) cafe_id!: number | null;
  @ApiProperty({ enum: SubscriptionStatus, example: SubscriptionStatus.PENDING })
  status!: SubscriptionStatus;
  @ApiProperty({ example: '120.00' }) package_price_snapshot!: string;
  @ApiProperty() created_at!: Date;
}
