import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

import { ReturnCondition } from './return-inspection.policy.js';

export class CreateReturnInspectionDto {
  @ApiProperty({ enum: ReturnCondition, example: ReturnCondition.GOOD })
  @IsEnum(ReturnCondition)
  condition!: ReturnCondition;

  @ApiProperty({ example: 1, minimum: 0, maximum: 2147483647 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  good_quantity!: number;

  @ApiProperty({ example: 0, minimum: 0, maximum: 2147483647 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  damaged_quantity!: number;

  @ApiPropertyOptional({
    type: String,
    example: 'One game is missing a piece.',
    description: 'Required for every condition other than GOOD.',
    maxLength: 1000,
    nullable: true,
  })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}
