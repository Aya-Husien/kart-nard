import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { Cafe } from '../cafe/cafe.model.js';
import { CafeGame } from '../cafe/cafe-game.model.js';
import { CafeBookingSlot } from './models/cafe-booking-slot.model.js';
import { CafeGameReservation } from './models/cafe-game-reservation.model.js';
import { CAFE_BOOKING_DURATION_MINUTES, CAFE_BOOKING_TIME_ZONE } from './cafe-reservation.constants.js';
import type { MyCafeReservationRow } from './dto/my-cafe-reservation.dto.js';

export interface AvailableSlotRow {
  start_time: string;
  starts_at: Date;
  ends_at: Date;
}
export type CompleteReservationResult =
  | { outcome: 'COMPLETED' }
  | { outcome: 'NOT_FOUND' }
  | { outcome: 'NOT_ACTIVE' }
  | { outcome: 'NOT_DUE'; remainingMs: number };

  export type ReservationCancellationActor = 'USER' | 'ADMIN';

export type CancelReservationResult =
  | { outcome: 'CANCELLED' }
  | { outcome: 'NOT_FOUND' }
  | { outcome: 'NOT_OWNER' }
  | { outcome: 'ALREADY_CANCELLED' }
  | { outcome: 'ALREADY_COMPLETED' }
  | { outcome: 'TOO_LATE' }
  | { outcome: 'RESERVATION_ENDED' };

@Injectable()
export class CafeReservationsRepository {
  
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    @InjectModel(Cafe) private readonly cafes: typeof Cafe,
    @InjectModel(CafeGame) private readonly cafeGames: typeof CafeGame,
    @InjectModel(CafeBookingSlot) private readonly slots: typeof CafeBookingSlot,
    @InjectModel(CafeGameReservation) private readonly reservations: typeof CafeGameReservation,
  ) {}

  async findAvailableSlots(
    cafeId: number,
    gameId: number,
    date: string,
  ): Promise<AvailableSlotRow[]> {
    const rows = await this.db.query<AvailableSlotRow>(
      `WITH target AS (
         SELECT c.id AS cafe_id,
                cg.id AS cafe_game_id,
                c.opens_at,
                c.closes_at,
                CAST(:date AS date) AS booking_date
         FROM cafes c
         INNER JOIN cafe_games cg ON cg.cafe_id = c.id
         INNER JOIN games g ON g.id = cg.game_id
         WHERE c.id = :cafeId
           AND cg.game_id = :gameId
           AND c.status = 'ACTIVE'
           AND g.status = 'ACTIVE'
           AND g.deleted_at IS NULL
       ),
       candidates AS (
         SELECT s.start_time,
                t.cafe_game_id,
                ((t.booking_date + s.start_time) AT TIME ZONE :timeZone) AS starts_at,
                (((t.booking_date + s.start_time) AT TIME ZONE :timeZone)
                  + make_interval(mins => :duration)) AS ends_at,
                ((t.booking_date + t.opens_at
                  + CASE WHEN t.closes_at <= t.opens_at
                               AND s.start_time <= t.closes_at
                         THEN INTERVAL '-1 day' ELSE INTERVAL '0 day' END)
                  AT TIME ZONE :timeZone) AS opens_at,
                ((t.booking_date + t.closes_at
                  + CASE WHEN t.closes_at <= t.opens_at
                               AND s.start_time > t.opens_at
                         THEN INTERVAL '1 day' ELSE INTERVAL '0 day' END)
                  AT TIME ZONE :timeZone) AS closes_at
         FROM target t
         INNER JOIN cafe_booking_slots s ON s.cafe_id = t.cafe_id
       )
       SELECT to_char(start_time, 'HH24:MI') AS start_time,
              starts_at,
              ends_at
       FROM candidates c
       WHERE starts_at >= opens_at
         AND ends_at <= closes_at
         AND starts_at > NOW()
         AND NOT EXISTS (
           SELECT 1
           FROM cafe_game_reservations r
           WHERE r.cafe_game_id = c.cafe_game_id
             AND r.status = 'CONFIRMED'
             AND r.starts_at < c.ends_at
             AND r.ends_at > c.starts_at
         )
       ORDER BY starts_at ASC`,
      {
        replacements: {
          cafeId,
          gameId,
          date,
          timeZone: CAFE_BOOKING_TIME_ZONE,
          duration: CAFE_BOOKING_DURATION_MINUTES,
        },
        type: QueryTypes.SELECT,
      },
    );
    return rows;
  }

  async lockCafeGame(
    cafeId: number,
    gameId: number,
    transaction: Transaction,
  ): Promise<CafeGame | null> {
    return this.cafeGames.findOne({
      where: { cafe_id: cafeId, game_id: gameId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }

  async lockSlot(
    cafeId: number,
    startTime: string,
    transaction: Transaction,
  ): Promise<CafeBookingSlot | null> {
    return this.slots.findOne({
      where: { cafe_id: cafeId, start_time: startTime },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }

  async findCafe(cafeId: number, transaction?: Transaction): Promise<Cafe | null> {
    return this.cafes.findByPk(cafeId, { transaction });
  }

  async createReservation(
  values: {
    user_id: number;
    cafe_game_id: number;
    customer_name: string;
    customer_phone: string;
    players_count: number;
    starts_at: Date;
    ends_at: Date;
  },
  transaction: Transaction,
): Promise<CafeGameReservation> {
  return this.reservations.create(
    { ...values, status: 'CONFIRMED' },
    { transaction },
  );
}
  getConnection(): Sequelize {
    return this.db;
  }

  /** A customer's own reservations with cafe and game details, latest booking first. */
  async findByUser(userId: number, limit = 100): Promise<MyCafeReservationRow[]> {
    return this.db.query<MyCafeReservationRow>(
      `SELECT r.id,
              c.id AS cafe_id,
              c.name AS cafe_name,
              c.address AS cafe_address,
              g.id AS game_id,
              g.name AS game_name,
              m.media_url AS game_image_path,
              to_char(r.starts_at AT TIME ZONE :timeZone, 'YYYY-MM-DD') AS date,
              to_char(r.starts_at AT TIME ZONE :timeZone, 'HH24:MI') AS start_time,
              to_char(r.ends_at AT TIME ZONE :timeZone, 'HH24:MI') AS end_time,
              r.players_count,
              r.customer_name,
              r.customer_phone,
              r.status,
              r.created_at
       FROM cafe_game_reservations r
       INNER JOIN cafe_games cg ON cg.id = r.cafe_game_id
       INNER JOIN cafes c ON c.id = cg.cafe_id
       INNER JOIN games g ON g.id = cg.game_id
       LEFT JOIN LATERAL (
         SELECT media_url
         FROM media
         WHERE owner_type = 'GAME'
           AND owner_id = g.id
           AND is_primary = true
         ORDER BY id
         LIMIT 1
       ) m ON true
       WHERE r.user_id = :userId
       ORDER BY r.starts_at DESC, r.id DESC
       LIMIT :limit`,
      {
        replacements: { userId, limit, timeZone: CAFE_BOOKING_TIME_ZONE },
        type: QueryTypes.SELECT,
      },
    );
  }
    /**
   * Completes a confirmed reservation only when its end time has passed.
   * PostgreSQL is the source of truth for both status and time.
   */
  async completeIfDue(
    reservationId: number,
  ): Promise<CompleteReservationResult> {
    const completed = await this.db.query<{ id: number }>(
      `UPDATE cafe_game_reservations
       SET status = 'COMPLETED',
           updated_at = NOW()
       WHERE id = :reservationId
         AND status = 'CONFIRMED'
         AND ends_at <= NOW()
       RETURNING id`,
      {
        replacements: { reservationId },
        type: QueryTypes.SELECT,
      },
    );

    if (completed.length > 0) {
      return { outcome: 'COMPLETED' };
    }

    const rows = await this.db.query<{
      status: string;
      remaining_ms: string | null;
    }>(
      `SELECT
         status,
         CASE
           WHEN status = 'CONFIRMED' AND ends_at > NOW()
           THEN CEIL(
             EXTRACT(EPOCH FROM (ends_at - NOW())) * 1000
           )::BIGINT::TEXT
           ELSE NULL
         END AS remaining_ms
       FROM cafe_game_reservations
       WHERE id = :reservationId`,
      {
        replacements: { reservationId },
        type: QueryTypes.SELECT,
      },
    );

    const reservation = rows[0];

    if (!reservation) {
      return { outcome: 'NOT_FOUND' };
    }

    if (reservation.status === 'CONFIRMED') {
      return {
        outcome: 'NOT_DUE',
        remainingMs: Math.max(1, Number(reservation.remaining_ms ?? 1)),
      };
    }

    return { outcome: 'NOT_ACTIVE' };
  }
  async completeExpiredReservations(
  batchSize = 100,
): Promise<number[]> {
  return this.db.transaction(async (transaction) => {
    const rows = await this.db.query<{ id: number }>(
      `WITH expired_reservations AS (
         SELECT id
         FROM cafe_game_reservations
         WHERE status = 'CONFIRMED'
           AND ends_at <= NOW()
         ORDER BY ends_at ASC
         LIMIT :batchSize
         FOR UPDATE SKIP LOCKED
       )
       UPDATE cafe_game_reservations AS reservation
       SET status = 'COMPLETED',
           updated_at = NOW()
       FROM expired_reservations
       WHERE reservation.id = expired_reservations.id
         AND reservation.status = 'CONFIRMED'
       RETURNING reservation.id`,
      {
        replacements: { batchSize },
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    return rows.map((row) => row.id);
  });
}
async cancelReservation(
  reservationId: number,
  actorId: number,
  actorType: ReservationCancellationActor,
): Promise<CancelReservationResult> {
  const replacements = {
    reservationId,
    actorId,
    actorType,
  };

  const cancelled = await this.db.query<{ id: number }>(
    `UPDATE cafe_game_reservations
     SET status = 'CANCELLED',
         cancelled_at = NOW(),
         cancelled_by = :actorId,
         cancellation_actor_type = :actorType,
         updated_at = NOW()
     WHERE id = :reservationId
       AND status = 'CONFIRMED'
       AND (
         (
           :actorType = 'USER'
           AND user_id = :actorId
           AND starts_at >= NOW() + INTERVAL '2 hours'
         )
         OR
         (
           :actorType = 'ADMIN'
           AND ends_at > NOW()
         )
       )
     RETURNING id`,
    {
      replacements,
      type: QueryTypes.SELECT,
    },
  );

  if (cancelled.length > 0) {
    return { outcome: 'CANCELLED' };
  }

  // Read the latest state to determine why cancellation was rejected.
  const rows = await this.db.query<{
    user_id: number;
    status: string;
    starts_at: Date;
    ends_at: Date;
    database_now: Date;
  }>(
    `SELECT
       user_id,
       status,
       starts_at,
       ends_at,
       NOW() AS database_now
     FROM cafe_game_reservations
     WHERE id = :reservationId`,
    {
      replacements: { reservationId },
      type: QueryTypes.SELECT,
    },
  );

  const reservation = rows[0];

  if (!reservation) {
    return { outcome: 'NOT_FOUND' };
  }

  // Do not disclose whether another customer's reservation exists.
  if (
    actorType === 'USER' &&
    reservation.user_id !== actorId
  ) {
    return { outcome: 'NOT_OWNER' };
  }

  if (reservation.status === 'CANCELLED') {
    return { outcome: 'ALREADY_CANCELLED' };
  }

  if (reservation.status === 'COMPLETED') {
    return { outcome: 'ALREADY_COMPLETED' };
  }

  if (reservation.status !== 'CONFIRMED') {
    return { outcome: 'ALREADY_COMPLETED' };
  }

  const now = new Date(reservation.database_now).getTime();

  if (actorType === 'USER') {
    const startsAt = new Date(reservation.starts_at).getTime();
    const cancellationDeadline = startsAt - 2 * 60 * 60 * 1000;

    if (now > cancellationDeadline) {
      return { outcome: 'TOO_LATE' };
    }
  }

  if (
    actorType === 'ADMIN' &&
    new Date(reservation.ends_at).getTime() <= now
  ) {
    return { outcome: 'RESERVATION_ENDED' };
  }

  // The state may have changed concurrently after the failed UPDATE.
  return { outcome: 'ALREADY_COMPLETED' };
}
}
