import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, Min, Max, ValidateIf, IsString, Matches } from 'class-validator';
import { MAX_RENTAL_DAYS } from '../booking/booking-date.policy.js';

export class CreateOrderItemDto {
  @ApiProperty({ example: 5 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  game_id!: number;

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  quantity!: number;

  @ApiPropertyOptional({
    example: 3,
    description: 'Required only for RENTAL (days)',
    minimum: 1,
    maximum: MAX_RENTAL_DAYS,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_RENTAL_DAYS)
  rental_duration?: number;

  @ApiPropertyOptional({ type: String, format: 'date', description: 'Rental only: today through today + 7 days' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  requested_start_date?: string;

  @ApiPropertyOptional({ type: String, format: 'date', description: 'Rental only: exclusive return date, 1–30 days after start' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  requested_end_date?: string;
}
