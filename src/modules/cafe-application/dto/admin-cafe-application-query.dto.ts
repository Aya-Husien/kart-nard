import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { CafeApplicationStatus } from '../enums/cafe-application-status.enum.js';

export class AdminCafeApplicationQueryDto {
  @ApiPropertyOptional({ enum: CafeApplicationStatus })
  @IsOptional() @IsEnum(CafeApplicationStatus)
  status?: CafeApplicationStatus;

  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50)
  limit?: number;

  @ApiPropertyOptional({ description: 'next_cursor of the previous page' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(2147483647)
  cursor?: number;
}
