import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';

export enum CouponStatus {
  AVAILABLE = 'AVAILABLE', USED = 'USED', EXPIRED = 'EXPIRED',
  INACTIVE = 'INACTIVE', SCHEDULED = 'SCHEDULED',
}

export class CouponsQueryDto {
  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt() @Min(1) @Max(100)
  limit: number = 20;

  @ApiPropertyOptional({ type: Number, description: 'next_cursor from the previous page' })
  @IsOptional() @Type(() => Number)
  @IsInt() @Min(1) @Max(2147483647)
  before_id?: number;

  @ApiPropertyOptional({ enum: CouponStatus })
  @IsOptional() @IsEnum(CouponStatus)
  status?: CouponStatus;
}

export class AdminCouponsQueryDto extends CouponsQueryDto {
  @ApiPropertyOptional({ type: Number })
  @IsOptional() @Type(() => Number)
  @IsInt() @Min(1) @Max(2147483647)
  user_id?: number;
}
