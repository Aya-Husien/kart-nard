import { ApiProperty } from '@nestjs/swagger';
import { toPublicUrl } from '../../media/media-url.js';
import { CAFE_RESERVATION_STATUSES, type CafeReservationStatus } from '../cafe-reservation.constants.js';

/** One row of `CafeReservationsRepository.findByUser` (date and times already in cafe local time). */
export interface MyCafeReservationRow {
  id: number;
  cafe_id: number;
  cafe_name: string;
  cafe_address: string | null;
  game_id: number;
  game_name: string;
  game_image_path: string | null;
  date: string;
  start_time: string;
  end_time: string | null;
  players_count: number;
  customer_name: string;
  customer_phone: string;
  status: CafeReservationStatus;
  created_at: Date | string;
}

/** A customer's own cafe game reservation, as listed by GET /cafe-reservations/me. */
export class MyCafeReservationDto {
  @ApiProperty({ example: 12 }) id!: number;
  @ApiProperty({ example: 3 }) cafe_id!: number;
  @ApiProperty({ example: 'Dice Corner' }) cafe_name!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Damascus, Al-Mazzeh' }) cafe_address!: string | null;
  @ApiProperty({ example: 30 }) game_id!: number;
  @ApiProperty({ example: 'Catan' }) game_name!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Public URL of the game primary image' })
  game_image_url!: string | null;
  @ApiProperty({ example: '2026-12-06', description: 'Booking date (YYYY-MM-DD, Asia/Damascus)' }) date!: string;
  @ApiProperty({ example: '18:00', description: 'Start time (HH:MM, Asia/Damascus)' }) start_time!: string;
  @ApiProperty({ type: String, nullable: true, example: '21:00', description: 'End time (HH:MM, Asia/Damascus)' })
  end_time!: string | null;
  @ApiProperty({ example: 4 }) players_count!: number;
  @ApiProperty({ example: 'Sami' }) customer_name!: string;
  @ApiProperty({ example: '0999999999' }) customer_phone!: string;
  @ApiProperty({ enum: CAFE_RESERVATION_STATUSES, example: 'CONFIRMED' }) status!: CafeReservationStatus;
  @ApiProperty({ example: '2026-12-05T10:15:00.000Z' }) created_at!: string;

  static from(row: MyCafeReservationRow): MyCafeReservationDto {
    return {
      id: Number(row.id),
      cafe_id: Number(row.cafe_id),
      cafe_name: row.cafe_name,
      cafe_address: row.cafe_address ?? null,
      game_id: Number(row.game_id),
      game_name: row.game_name,
      game_image_url: row.game_image_path ? toPublicUrl(row.game_image_path) : null,
      date: row.date,
      start_time: row.start_time,
      end_time: row.end_time ?? null,
      players_count: Number(row.players_count),
      customer_name: row.customer_name,
      customer_phone: row.customer_phone,
      status: row.status,
      created_at: new Date(row.created_at).toISOString(),
    };
  }
}
