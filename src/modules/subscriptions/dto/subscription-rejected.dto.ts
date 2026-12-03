import { ApiProperty } from '@nestjs/swagger';

export class SubscriptionRejectedDto {
  @ApiProperty({ example: 42 })
  id!: number;

  @ApiProperty({ example: 'REJECTED', enum: ['REJECTED'] })
  status!: 'REJECTED';

  @ApiProperty({ example: 7 })
  handled_by!: number;

  @ApiProperty({ example: '2026-12-03T01:30:00.000Z', format: 'date-time' })
  rejected_at!: Date;
}
