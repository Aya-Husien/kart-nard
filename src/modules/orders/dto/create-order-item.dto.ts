import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, Min, Max, ValidateIf } from 'class-validator';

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
    maximum: 365,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(365)
  rental_duration?: number;
}
