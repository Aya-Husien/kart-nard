import { ApiProperty } from '@nestjs/swagger';

export class SubscriptionApprovedDto {
  @ApiProperty({ example: 42 })
  id!: number;

  @ApiProperty({ example: 'APPROVED', enum: ['APPROVED'] })
  status!: 'APPROVED';

  @ApiProperty({ example: 7 })
  handled_by!: number;

  @ApiProperty({ example: '2026-12-03T01:30:00.000Z', format: 'date-time' })
  admin_approved_at!: Date;

  @ApiProperty({ example: '2026-12-06T01:30:00.000Z', format: 'date-time' })
  selection_deadline_at!: Date;
}
