import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCafeGameReservationDto {
  @ApiProperty({ example: 'ليث الشامي', maxLength: 150 })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  customer_name!: string;

  @ApiProperty({ example: '0933123456', maxLength: 32 })
  @Transform(trim)
  @IsString()
  @Matches(/^\+?[0-9][0-9 ()-]{5,30}$/)
  customer_phone!: string;

  @ApiProperty({ example: 4, minimum: 1, description: 'Any positive integer; game min/max player metadata is not enforced.' })
  @IsInt()
  @Min(1)
  players_count!: number;

  @ApiProperty({ example: '2026-12-10' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @ApiProperty({ example: '16:00' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  start_time!: string;
}
