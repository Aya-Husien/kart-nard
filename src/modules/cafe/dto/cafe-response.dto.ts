import { ApiProperty } from '@nestjs/swagger';
import { CAFE_STATUSES, type CafeStatus } from '../cafes.constants.js';
import type { Cafe } from '../cafe.model.js';

// Postgres TIME comes back as 'HH:MM:SS' -> API exposes 'HH:mm'.
const formatTime = (time: string): string => time.slice(0, 5);

export class CafeResponseDto {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty() description!: string;
  @ApiProperty({ example: '09:00' }) opens_at!: string;
  @ApiProperty({ example: '23:30' }) closes_at!: string;
  @ApiProperty() address!: string;
  @ApiProperty() phone!: string;
  @ApiProperty({ enum: CAFE_STATUSES }) status!: CafeStatus;

  static from(c: Cafe): CafeResponseDto {
    return {
      id: c.id,
      name: c.name,
      description: c.description,
      opens_at: formatTime(c.opens_at),
      closes_at: formatTime(c.closes_at),
      address: c.address,
      phone: c.phone,
      status: c.status,
    };
  }
}
