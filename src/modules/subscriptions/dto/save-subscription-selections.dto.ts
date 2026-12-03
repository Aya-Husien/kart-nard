import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize, IsArray, IsDateString, IsInt, IsOptional, IsString,
  Matches, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';

export class SubscriptionGameQuantityDto {
  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  game_id!: number;

  @ApiProperty({ example: 2, description: 'Quantity contributes to games_per_week and max_c_games limits' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;
}

export class SubscriptionWeekSelectionDto {
  @ApiProperty({ example: 1, minimum: 1, maximum: 4 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  week_number!: number;

  @ApiProperty({ type: [SubscriptionGameQuantityDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SubscriptionGameQuantityDto)
  games!: SubscriptionGameQuantityDto[];
}

export class FinalizeSubscriptionSelectionsDto {
  @ApiProperty({ example: '2026-12-10T10:00:00+03:00', description: 'First weekly delivery. Must be at least 24 hours after finalization.' })
  @IsDateString({ strict: true })
  @Matches(/(?:Z|[+-](?:0\d|1\d|2[0-3]):?[0-5]\d)$/i, { message: 'first_delivery_at must include a timezone offset' })
  first_delivery_at!: string;

  @ApiPropertyOptional({ example: 'Damascus, Al-Mazzeh, Building 12', maxLength: 500, description: 'Required for B2C. B2B address is taken from the cafe profile.' })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  address?: string;

  @ApiProperty({ type: [SubscriptionWeekSelectionDto], description: 'Exactly four weeks, numbered 1 through 4' })
  @IsArray()
  @ArrayMinSize(4)
  @ValidateNested({ each: true })
  @Type(() => SubscriptionWeekSelectionDto)
  weeks!: SubscriptionWeekSelectionDto[];
}

export class UpdateSubscriptionWeekSelectionDto {
  @ApiProperty({ type: [SubscriptionGameQuantityDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SubscriptionGameQuantityDto)
  games!: SubscriptionGameQuantityDto[];
}
