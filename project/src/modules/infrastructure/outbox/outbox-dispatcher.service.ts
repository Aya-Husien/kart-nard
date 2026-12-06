import {
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';

import { QUEUES } from '../queue/queue.constants.js';
import {
  CAFE_RESERVATION_JOBS,
  OUTBOX_AGGREGATES,
  OUTBOX_DISPATCH_CONFIG,
  OUTBOX_EVENTS,
} from './outbox.constants.js';
import {
  OutboxRepository,
  type ClaimedOutboxEvent,
} from './outbox.repository.js';
import { Cron } from '@nestjs/schedule';
interface CafeReservationCompletePayload {
  reservationId: number;
  endsAt: string;
}

@Injectable()
export class OutboxDispatcherService {
  private readonly logger = new Logger(OutboxDispatcherService.name);
private isDispatching = false;
  constructor(
    private readonly outboxRepository: OutboxRepository,

    @InjectQueue(QUEUES.CAFE_RESERVATIONS)
    private readonly reservationsQueue: Queue,
  ) {}

  /**
   * Claims and publishes a batch of pending outbox events.
   *
   * This method can safely be invoked by multiple application instances.
   */
  async dispatchPendingEvents(): Promise<void> {
    const events = await this.outboxRepository.claimPending({
      limit: OUTBOX_DISPATCH_CONFIG.BATCH_SIZE,
      maxAttempts: OUTBOX_DISPATCH_CONFIG.MAX_ATTEMPTS,
      lockTimeoutMs: OUTBOX_DISPATCH_CONFIG.LOCK_TIMEOUT_MS,
    });

    if (events.length === 0) {
      return;
    }

    this.logger.log(`Claimed ${events.length} outbox event(s)`);

    for (const event of events) {
      await this.dispatchEvent(event);
    }
  }

  private async dispatchEvent(
    event: ClaimedOutboxEvent,
  ): Promise<void> {
    try {
      await this.publishEvent(event);

      const marked = await this.outboxRepository.markPublished(
        event.id,
        event.locked_at,
      );

      if (!marked) {
        this.logger.warn(
          `Outbox event ${event.id} was published, but its lock is no longer owned by this dispatcher`,
        );
      }
        } catch (error) {
      const errorMessage = this.getErrorMessage(error);
      const retryDelayMs = this.calculateRetryDelay(event.attempts + 1);

      try {
        const updatedAttempts = await this.outboxRepository.markFailed(
          event.id,
          event.locked_at,
          errorMessage,
          retryDelayMs,
        );

        if (updatedAttempts === null) {
          this.logger.warn(
            `Could not record failure for outbox event ${event.id}; its lock may have expired`,
          );
          return;
        }

        this.logger.error(
          `Failed to publish outbox event ${event.id}. Attempt ${updatedAttempts}/${OUTBOX_DISPATCH_CONFIG.MAX_ATTEMPTS}. ${errorMessage}`,
        );
      } catch (recordError) {
        this.logger.error(
          `Could not persist failure for outbox event ${event.id}: ${this.getErrorMessage(recordError)}`,
        );
      }
    }
  }

  private async publishEvent(
    event: ClaimedOutboxEvent,
  ): Promise<void> {
    if (
      event.event_type === OUTBOX_EVENTS.CAFE_RESERVATION_COMPLETE &&
      event.aggregate_type === OUTBOX_AGGREGATES.CAFE_GAME_RESERVATION
    ) {
      await this.publishCafeReservationCompletion(event);
      return;
    }

    throw new Error(
      `Unsupported outbox event: ${event.event_type} (${event.aggregate_type})`,
    );
  }

  private async publishCafeReservationCompletion(
    event: ClaimedOutboxEvent,
  ): Promise<void> {
    const payload = this.validateCafeReservationPayload(event);

    const delay = Math.max(
      0,
      new Date(payload.endsAt).getTime() - Date.now(),
    );

    await this.reservationsQueue.add(
      CAFE_RESERVATION_JOBS.COMPLETE,
      {
        reservationId: payload.reservationId,
        endsAt: payload.endsAt,
      },
      {
        // BullMQ custom job IDs must not contain ":".
        // A stable ID prevents duplicate jobs for the same reservation.
        jobId: `cafe-reservation-complete-${payload.reservationId}`,
        delay,
      },
    );
  }

  private validateCafeReservationPayload(
    event: ClaimedOutboxEvent,
  ): CafeReservationCompletePayload {
    const payload = event.payload as Partial<CafeReservationCompletePayload>;

    if (
      !Number.isInteger(payload.reservationId) ||
      payload.reservationId! <= 0
    ) {
      throw new Error(
        `Invalid reservationId in outbox event ${event.id}`,
      );
    }

    if (
      typeof payload.endsAt !== 'string' ||
      Number.isNaN(Date.parse(payload.endsAt))
    ) {
      throw new Error(
        `Invalid endsAt in outbox event ${event.id}`,
      );
    }

    if (payload.reservationId !== event.aggregate_id) {
      throw new Error(
        `Outbox event ${event.id} aggregate_id does not match reservationId`,
      );
    }

    return {
      reservationId: payload.reservationId,
      endsAt: payload.endsAt,
    };
  }

  private calculateRetryDelay(attempt: number): number {
    const delay =
      OUTBOX_DISPATCH_CONFIG.BASE_RETRY_DELAY_MS *
      2 ** Math.max(0, attempt - 1);

    return Math.min(
      delay,
      OUTBOX_DISPATCH_CONFIG.MAX_RETRY_DELAY_MS,
    );
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof Error) {
      return error.stack ?? error.message;
    }

    return String(error);
  }
  @Cron('*/5 * * * * *', {
  name: 'outbox-dispatcher',
})
async handleScheduledDispatch(): Promise<void> {
  if (this.isDispatching) {
    return;
  }

  this.isDispatching = true;

  try {
    await this.dispatchPendingEvents();
  } catch (error) {
    this.logger.error(
      'Outbox scheduled dispatch failed',
      this.getErrorMessage(error),
    );
  } finally {
    this.isDispatching = false;
  }
}
}