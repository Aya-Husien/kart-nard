import { Injectable, NotFoundException } from '@nestjs/common';
import { QueryTypes } from 'sequelize';
import { CafeReservationsRepository } from './cafe-reservations.repository.js';
import { CAFE_BOOKING_DURATION_MINUTES, CAFE_BOOKING_TIME_ZONE } from './cafe-reservation.constants.js';

@Injectable()
export class CafeAvailabilityService {
  constructor(private readonly repository: CafeReservationsRepository) {}

  async getAvailability(cafeId: number, gameId: number, date: string) {
    const slots = await this.repository.findAvailableSlots(cafeId, gameId, date);

    // Distinguish an invalid cafe/game pair from a valid pair with no free slots.
    // The availability query returns no rows in both cases, so verify the pair separately.
    const db = this.repository.getConnection();
    const [target] = await db.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM cafes c
         INNER JOIN cafe_games cg ON cg.cafe_id = c.id
         INNER JOIN games g ON g.id = cg.game_id
         WHERE c.id = :cafeId
           AND cg.game_id = :gameId
           AND c.status = 'ACTIVE'
           AND g.status = 'ACTIVE'
           AND g.deleted_at IS NULL
       ) AS exists`,
      { replacements: { cafeId, gameId }, type: QueryTypes.SELECT },
    );
    if (!target?.exists) {
      throw new NotFoundException({
        code: 'CAFE_GAME_NOT_FOUND',
        message: 'Active game was not found in this cafe',
      });
    }

    return {
      date,
      duration_minutes: CAFE_BOOKING_DURATION_MINUTES,
      available_slots: slots.map((slot) => ({
        start_time: slot.start_time,
        end_time: new Intl.DateTimeFormat('en-GB', {
          timeZone: CAFE_BOOKING_TIME_ZONE,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(new Date(slot.ends_at)),
      })),
    };
  }
}
