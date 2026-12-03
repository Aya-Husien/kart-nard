import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class CreateSubscriptionDto {
  @ApiProperty({ minimum: 1, example: 2, description: 'An active package matching the endpoint type' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  package_id!: number;
}
