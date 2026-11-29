import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsString,
  MinLength,
  MaxLength,
  ValidateIf,
  ValidateNested,
  IsObject,
  IsDefined,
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
    example: 'RENT10',
    description: 'Rental only',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  coupon_code?: string;

  @ApiProperty({ type: [CreateOrderItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}
