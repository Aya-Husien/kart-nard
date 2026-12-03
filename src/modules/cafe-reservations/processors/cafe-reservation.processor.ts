import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import {
  DelayedError,
  Job,
  UnrecoverableError,
} from 'bullmq';

import { QUEUES } from '../../infrastructure/queue/queue.constants.js';
import { CAFE_RESERVATION_JOBS } from '../../infrastructure/outbox/outbox.constants.js';
import { CafeReservationsRepository } from '../cafe-reservations.repository.js';

interface CompleteReservationJobData {
  reservationId: number;
  endsAt: string;
}

@Processor(QUEUES.CAFE_RESERVATIONS)
export class CafeReservationProcessor extends WorkerHost {
  private readonly logger = new Logger(CafeReservationProcessor.name);

  constructor(
    private readonly reservationsRepository: CafeReservationsRepository,
  ) {
    super();
  }

  async process(
    job: Job<CompleteReservationJobData>,
  ): Promise<void> {
    if (job.name !== CAFE_RESERVATION_JOBS.COMPLETE) {
      throw new UnrecoverableError(
        `Unsupported cafe reservation job: ${job.name}`,
      );
    }

    const reservationId = job.data?.reservationId;

    if (!Number.isInteger(reservationId) || reservationId <= 0) {
      throw new UnrecoverableError(
        'Invalid reservationId in cafe reservation job',
      );
    }

    const result =
      await this.reservationsRepository.completeIfDue(reservationId);

    switch (result.outcome) {
      case 'COMPLETED':
        this.logger.log(
          `Reservation ${reservationId} completed successfully`,
        );
        return;

      case 'NOT_FOUND':
        this.logger.warn(
          `Reservation ${reservationId} no longer exists; job ignored`,
        );
        return;

      case 'NOT_ACTIVE':
        this.logger.log(
          `Reservation ${reservationId} is no longer CONFIRMED; job ignored`,
        );
        return;

      case 'NOT_DUE': {
        const delayMs = Math.max(1000, result.remainingMs);

        this.logger.warn(
          `Reservation ${reservationId} is not due yet. Rescheduling in ${delayMs}ms`,
        );

        await job.moveToDelayed(
          Date.now() + delayMs,
          job.token,
        );

        throw new DelayedError();
      }
    }
  }
}