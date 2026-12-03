import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

export class AddCafeMediaDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  primary_index?: number;
}
