import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CafeReservationsRepository } from './cafe-reservations.repository.js';

@Injectable()
export class CafeReservationRecoveryService {
  private readonly logger = new Logger(
    CafeReservationRecoveryService.name,
  );

  private isRecovering = false;

  constructor(
    private readonly repository: CafeReservationsRepository,
  ) {}

  /**
   * Recovers reservations whose completion jobs were missed.
   * PostgreSQL remains the source of truth.
   */
  @Cron('0 * * * * *', {
    name: 'cafe-reservation-recovery',
  })
  async recoverExpiredReservations(): Promise<void> {
    if (this.isRecovering) {
      return;
    }

    this.isRecovering = true;

    try {
  let totalCompleted = 0;
  const maxBatches = 10;
  const batchSize = 100;

  for (let i = 0; i < maxBatches; i++) {
    const completedIds =
      await this.repository.completeExpiredReservations(batchSize);

    totalCompleted += completedIds.length;

    if (completedIds.length < batchSize) {
      break;
    }
  }

  if (totalCompleted > 0) {
    this.logger.warn(
      `Recovery completed ${totalCompleted} expired reservation(s)`,
    );
  }
} catch (error) {
  this.logger.error(
    'Cafe reservation recovery failed',
    error instanceof Error ? error.stack : String(error),
  );
} finally {
      this.isRecovering = false;
    }
  }
}