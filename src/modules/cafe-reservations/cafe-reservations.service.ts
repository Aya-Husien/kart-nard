import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { DatabaseError, QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { CafeReservationsRepository } from './cafe-reservations.repository.js';
import { OutboxService } from '../infrastructure/outbox/outbox.service.js';
import {
  OUTBOX_AGGREGATES,
  OUTBOX_EVENTS,
} from '../infrastructure/outbox/outbox.constants.js';
import { CreateCafeGameReservationDto } from './dto/create-cafe-game-reservation.dto.js';
import {
  CAFE_BOOKING_DURATION_MINUTES,
  CAFE_BOOKING_TIME_ZONE,
} from './cafe-reservation.constants.js';
import { MyCafeReservationDto } from './dto/my-cafe-reservation.dto.js';
@Injectable()
export class CafeReservationsService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: CafeReservationsRepository,
    private readonly outboxService: OutboxService,
  ) {}

  async create( cafeId: number,
  gameId: number,
  userId: number,
  dto: CreateCafeGameReservationDto,) {
    this.assertRealDate(dto.date);

    try {
      return await this.db.transaction(async (transaction) => {
        const cafeGame = await this.repository.lockCafeGame(cafeId, gameId, transaction);
        if (!cafeGame) {
          throw new NotFoundException({
            code: 'CAFE_GAME_NOT_FOUND',
            message: 'Game was not found in this cafe',
          });
        }

        const cafe = await this.repository.findCafe(cafeId, transaction);
        if (!cafe || cafe.status !== 'ACTIVE') {
          throw new NotFoundException({ code: 'CAFE_NOT_FOUND', message: 'Active cafe not found' });
        }

        // Lock the configured slot so an admin cannot remove it while this booking is being created.
        const slot = await this.repository.lockSlot(cafeId, dto.start_time, transaction);
        if (!slot) {
          throw new ConflictException({
            code: 'BOOKING_SLOT_UNAVAILABLE',
            message: 'This start time is not configured for the cafe',
          });
        }

        const [candidate] = await this.db.query<{
          starts_at: Date;
          ends_at: Date;
          is_within_opening_hours: boolean;
          is_future: boolean;
        }>(
          `WITH candidate AS (
             SELECT
               ((CAST(:date AS date) + CAST(:startTime AS time)) AT TIME ZONE :timeZone) AS starts_at,
               (((CAST(:date AS date) + CAST(:startTime AS time)) AT TIME ZONE :timeZone)
                 + make_interval(mins => :duration)) AS ends_at,
               ((CAST(:date AS date) + CAST(:opensAt AS time)
                 + CASE WHEN CAST(:closesAt AS time) <= CAST(:opensAt AS time)
                              AND CAST(:startTime AS time) <= CAST(:closesAt AS time)
                        THEN INTERVAL '-1 day' ELSE INTERVAL '0 day' END)
                 AT TIME ZONE :timeZone) AS opens_at,
               ((CAST(:date AS date) + CAST(:closesAt AS time)
                 + CASE WHEN CAST(:closesAt AS time) <= CAST(:opensAt AS time)
                              AND CAST(:startTime AS time) > CAST(:opensAt AS time)
                        THEN INTERVAL '1 day' ELSE INTERVAL '0 day' END)
                 AT TIME ZONE :timeZone) AS closes_at
           )
           SELECT starts_at, ends_at,
                  (starts_at >= opens_at AND ends_at <= closes_at) AS is_within_opening_hours,
                  (starts_at > NOW()) AS is_future
           FROM candidate`,
          {
            replacements: {
              date: dto.date,
              startTime: dto.start_time,
              opensAt: cafe.opens_at,
              closesAt: cafe.closes_at,
              timeZone: CAFE_BOOKING_TIME_ZONE,
              duration: CAFE_BOOKING_DURATION_MINUTES,
            },
            type: QueryTypes.SELECT,
            transaction,
          },
        );

        if (!candidate?.is_within_opening_hours) {
          throw new BadRequestException({
            code: 'OUTSIDE_CAFE_OPENING_HOURS',
            message: 'The complete booking period must fit within cafe opening hours',
          });
        }
        if (!candidate.is_future) {
          throw new BadRequestException({
            code: 'BOOKING_TIME_IN_PAST',
            message: 'Booking start time must be in the future',
          });
        }

        const available = await this.repository.findAvailableSlots(cafeId, gameId, dto.date);
        if (!available.some((item) => item.start_time === dto.start_time)) {
          throw new ConflictException({
            code: 'BOOKING_SLOT_UNAVAILABLE',
            message: 'This booking time is no longer available',
          });
        }

        const reservation = await this.repository.createReservation(
  {
    user_id: userId,
    cafe_game_id: cafeGame.id,
    customer_name: dto.customer_name,
    customer_phone: dto.customer_phone,
    players_count: dto.players_count,
    starts_at: new Date(candidate.starts_at),
    ends_at: new Date(candidate.ends_at),
  },
  transaction,
);
        // Same transaction as the reservation: both are saved or neither is.
        // The dispatcher later publishes a delayed completion job for ends_at.
        await this.outboxService.addEvent(
          {
            event_type: OUTBOX_EVENTS.CAFE_RESERVATION_COMPLETE,
            aggregate_type: OUTBOX_AGGREGATES.CAFE_GAME_RESERVATION,
            aggregate_id: reservation.id,
            payload: {
              reservationId: reservation.id,
              endsAt: new Date(reservation.ends_at).toISOString(),
            },
          },
          transaction,
        );
        return {
          id: reservation.id,
          cafe_game_id: reservation.cafe_game_id,
          customer_name: reservation.customer_name,
          customer_phone: reservation.customer_phone,
          players_count: reservation.players_count,
          starts_at: reservation.starts_at,
          ends_at: reservation.ends_at,
          status: reservation.status,
        };
      });
    } catch (error) {
      if (
        error instanceof DatabaseError &&
        (error as DatabaseError & { parent?: { code?: string } }).parent?.code === '23P01'
      ) {
        throw new ConflictException({
          code: 'BOOKING_SLOT_UNAVAILABLE',
          message: 'This game has already been booked for an overlapping period',
        });
      }
      throw error;
    }
  }

  private assertRealDate(value: string): void {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      throw new BadRequestException({
        code: 'INVALID_BOOKING_DATE',
        message: 'date must be a real calendar date in YYYY-MM-DD format',
      });
    }
  }

  /** The signed-in customer's cafe reservations, latest booking date/time first. */
  async findMine(userId: number): Promise<MyCafeReservationDto[]> {
    const rows = await this.repository.findByUser(userId);
    return rows.map((row) => MyCafeReservationDto.from(row));
  }

  async cancelByUser(
  reservationId: number,
  userId: number,
) {
  return this.cancelReservation(
    reservationId,
    userId,
    'USER',
  );
}

async cancelByAdmin(
  reservationId: number,
  adminId: number,
) {
  return this.cancelReservation(
    reservationId,
    adminId,
    'ADMIN',
  );
}

private async cancelReservation(
  reservationId: number,
  actorId: number,
  actorType: 'USER' | 'ADMIN',
) {
  const result = await this.repository.cancelReservation(
    reservationId,
    actorId,
    actorType,
  );

  switch (result.outcome) {
    case 'CANCELLED':
      return {
        id: reservationId,
        status: 'CANCELLED',
        message: 'Reservation cancelled successfully',
      };

    case 'NOT_FOUND':
      throw new NotFoundException({
        code: 'RESERVATION_NOT_FOUND',
        message: 'Reservation not found',
      });

    case 'NOT_OWNER':
      throw new NotFoundException({
        code: 'RESERVATION_NOT_FOUND',
        message: 'Reservation not found',
      });

    case 'ALREADY_CANCELLED':
      throw new ConflictException({
        code: 'RESERVATION_ALREADY_CANCELLED',
        message: 'Reservation is already cancelled',
      });

    case 'ALREADY_COMPLETED':
      throw new ConflictException({
        code: 'RESERVATION_ALREADY_COMPLETED',
        message: 'Completed reservations cannot be cancelled',
      });

    case 'TOO_LATE':
      throw new ConflictException({
        code: 'CANCELLATION_DEADLINE_PASSED',
        message: 'Reservations can only be cancelled at least 2 hours before their start time',
      });

    case 'RESERVATION_ENDED':
      throw new ConflictException({
        code: 'RESERVATION_ALREADY_ENDED',
        message: 'Reservations cannot be cancelled after their scheduled end time',
      });
  }
}
}
