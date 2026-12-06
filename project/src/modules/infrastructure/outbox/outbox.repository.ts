import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { OutboxEvent } from './models/outbox-event.model.js';

export interface CreateOutboxEventValues {
  event_type: string;
  aggregate_type: string;
  aggregate_id: number;
  payload: Record<string, unknown>;
  available_at?: Date;
}

export interface ClaimedOutboxEvent {
  id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: number;
  payload: Record<string, unknown>;
  available_at: Date;
  attempts: number;
  locked_at: Date;
}

@Injectable()
export class OutboxRepository {
  constructor(
    @InjectConnection()
    private readonly db: Sequelize,

    @InjectModel(OutboxEvent)
    private readonly outboxEvents: typeof OutboxEvent,
  ) {}

  /**
   * Creates an event inside the caller's transaction.
   * The caller is responsible for committing or rolling back.
   */
  async create(
    values: CreateOutboxEventValues,
    transaction: Transaction,
  ): Promise<OutboxEvent> {
    return this.outboxEvents.create(
      {
        ...values,
        available_at: values.available_at ?? new Date(),
      },
      { transaction },
    );
  }

  /**
   * Claims pending events safely across multiple dispatcher instances.
   *
   * Events with an expired lock can be reclaimed.
   * locked_at is truncated to milliseconds so it can also act
   * as a lease token in subsequent updates.
   */
  async claimPending(
    options: {
      limit: number;
      maxAttempts: number;
      lockTimeoutMs: number;
    },
  ): Promise<ClaimedOutboxEvent[]> {
    const { limit, maxAttempts, lockTimeoutMs } = options;

    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error('Outbox claim limit must be a positive integer');
    }

    if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
      throw new Error('Outbox maxAttempts must be a positive integer');
    }

    if (!Number.isInteger(lockTimeoutMs) || lockTimeoutMs < 1) {
      throw new Error('Outbox lockTimeoutMs must be a positive integer');
    }

    return this.db.transaction(async (transaction) => {
      const events = await this.db.query<ClaimedOutboxEvent>(
        `WITH candidates AS (
           SELECT id
           FROM outbox_events
           WHERE published_at IS NULL
             AND available_at <= NOW()
             AND attempts < :maxAttempts
             AND (
               locked_at IS NULL
               OR locked_at <= NOW() - (
                 :lockTimeoutMs * INTERVAL '1 millisecond'
               )
             )
           ORDER BY id ASC
           LIMIT :limit
           FOR UPDATE SKIP LOCKED
         )
         UPDATE outbox_events AS event
         SET locked_at = DATE_TRUNC('milliseconds', NOW()),
             updated_at = NOW()
         FROM candidates
         WHERE event.id = candidates.id
         RETURNING
           event.id,
           event.event_type,
           event.aggregate_type,
           event.aggregate_id,
           event.payload,
           event.available_at,
           event.attempts,
           event.locked_at`,
        {
          replacements: {
            limit,
            maxAttempts,
            lockTimeoutMs,
          },
          type: QueryTypes.SELECT,
          transaction,
        },
      );

      return events;
    });
  }

  /**
   * Marks an event as published only if the current dispatcher
   * still owns its lock lease.
   */
  async markPublished(
    id: string,
    lockedAt: Date,
  ): Promise<boolean> {
    const [affectedRows] = await this.outboxEvents.update(
      {
        published_at: new Date(),
        locked_at: null,
        last_error: null,
      },
      {
        where: {
          id,
          published_at: null,
          locked_at: lockedAt,
        },
      },
    );

    return affectedRows > 0;
  }

  /**
   * Records a failed publishing attempt.
   *
   * Attempts are incremented atomically in PostgreSQL.
   * Once maxAttempts is reached, claimPending will no longer
   * return this event, so it remains available for inspection.
   */
  async markFailed(
    id: string,
    lockedAt: Date,
    error: string,
    retryDelayMs: number,
  ): Promise<number | null> {
    if (!Number.isInteger(retryDelayMs) || retryDelayMs < 0) {
      throw new Error('retryDelayMs must be a non-negative integer');
    }

    const rows = await this.db.query<{ attempts: number }>(
      `UPDATE outbox_events
       SET attempts = attempts + 1,
           last_error = :error,
           available_at = NOW() + (
             :retryDelayMs * INTERVAL '1 millisecond'
           ),
           locked_at = NULL,
           updated_at = NOW()
       WHERE id = :id
         AND published_at IS NULL
         AND locked_at = :lockedAt
       RETURNING attempts`,
      {
        replacements: {
          id,
          lockedAt,
          error: error.slice(0, 10000),
          retryDelayMs,
        },
        type: QueryTypes.SELECT,
      },
    );

    return rows[0]?.attempts ?? null;
  }
}