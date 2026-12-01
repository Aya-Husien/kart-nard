
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  Min,
} from 'class-validator';

export class AddGameMediaDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  primary_index?: number;
}
