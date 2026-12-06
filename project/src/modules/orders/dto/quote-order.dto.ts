import { ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { CreateOrderDto } from './create-order.dto.js';

export class QuoteOrderDto extends OmitType(CreateOrderDto, ['address', 'expected_total_amount'] as const) {
  @ApiPropertyOptional({ description: 'Optional; address does not affect price.' })
  @IsOptional() @IsString() @MinLength(3) @MaxLength(500)
  address?: string;
}
