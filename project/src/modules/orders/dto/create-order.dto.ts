import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsString,
  MinLength,
  MaxLength,
  IsOptional,
  ValidateNested,
  IsObject,
  IsNumber,
  Min,
  Max,
  ValidateIf,
} from 'class-validator';

import { OrderType } from '../enums/order-type.enum.js';
import { CreateOrderItemDto } from './create-order-item.dto.js';

export class CreateOrderDto {
  @ApiProperty({ enum: OrderType, example: OrderType.RENTAL })
  @IsEnum(OrderType)
  order_type!: OrderType;

  @ApiProperty({
    example: 'Damascus, Al-Mazzeh, Building 12',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  address!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Rental only; omit or send null when no coupon is selected',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  coupon_code?: string | null;

  @ApiPropertyOptional({ example: 56250, description: 'Optional quoted payable amount. If the current price differs, creation returns 409.' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999.99)
  expected_total_amount?: number;

  @ApiProperty({ type: [CreateOrderItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}

