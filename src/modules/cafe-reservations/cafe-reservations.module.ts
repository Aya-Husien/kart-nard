import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { AuthModule } from '../auth/auth.module.js';
import { Cafe } from '../cafe/cafe.model.js';
import { CafeGame } from '../cafe/cafe-game.model.js';
import { Game } from '../../games/game.model.js';
import { CafeBookingSlot } from './models/cafe-booking-slot.model.js';
import { CafeGameReservation } from './models/cafe-game-reservation.model.js';
import { CafeBookingSlotsController } from './cafe-booking-slots.controller.js';
import { CafeReservationsController } from './cafe-reservations.controller.js';
import { CafeBookingSlotsService } from './cafe-booking-slots.service.js';
import { CafeAvailabilityService } from './cafe-availability.service.js';
import { CafeReservationsService } from './cafe-reservations.service.js';
import { CafeReservationsRepository } from './cafe-reservations.repository.js';
import { AdminCafeBookingSlotsGuard } from './guards/admin-cafe-booking-slots.guard.js';
import { OutboxEvent } from '../infrastructure/outbox/models/outbox-event.model.js';
import { User } from '../users/models/user.model.js';
import { OutboxModule } from '../infrastructure/outbox/outbox.module.js';
import { CafeReservationProcessor } from './processors/cafe-reservation.processor.js';
import { CafeReservationRecoveryService } from './cafe-reservation-recovery.service.js';
import { AdminCafeReservationCancellationController, CafeReservationCancellationController } from './cafe-reservation-cancellation.controller.js';

const queuesEnabled = process.env.ENABLE_QUEUES === 'true';
@Module({
  imports: [
    SequelizeModule.forFeature([
      Cafe,
      CafeGame,
      Game,
      CafeBookingSlot,
      CafeGameReservation,
       User,
    ]),
    AuthModule,
    OutboxModule,
  ],
  controllers: [CafeBookingSlotsController, CafeReservationsController,  CafeReservationCancellationController,
  AdminCafeReservationCancellationController,],
  providers: [
    CafeBookingSlotsService,
    CafeAvailabilityService,
    CafeReservationsService,
    CafeReservationsRepository,
    AdminCafeBookingSlotsGuard,
    ...(queuesEnabled
    ? [
        CafeReservationProcessor,
        CafeReservationRecoveryService,
      ]
    : [])

  ],
})
export class CafeReservationsModule {}
