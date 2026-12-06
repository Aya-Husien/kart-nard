import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { InjectQueue } from '@nestjs/bullmq';
import { Cron } from '@nestjs/schedule';
import type { Queue } from 'bullmq';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { isolatedOtpTestDatabase, OTP_DELIVERY_ATTEMPTS, OTP_DISPATCH_BATCH, OTP_JOB, OTP_QUEUE } from './otp.config.js';

export type OtpJobData = { codeId: number };

// Bound outstanding Redis writes even when the connection is unavailable.
const MAX_IMMEDIATE_PUBLISHES = 16;

@Injectable()
export class OtpDeliveryService {
  private readonly logger = new Logger(OtpDeliveryService.name);
  private immediatePublishes = 0;

  constructor(@InjectConnection() private readonly db: Sequelize, @InjectQueue(OTP_QUEUE) private readonly queue: Queue<OtpJobData>) {
    this.queue.on('error', () => this.logger.warn('OTP queue connection unavailable'));
  }

  private deliveryEnabled(): boolean {
    return !isolatedOtpTestDatabase() || Boolean(process.env.OTP_E2E_SMTP_PORT);
  }

  private job(codeId: number) {
    return {
      name: OTP_JOB, data: { codeId },
      opts: { jobId: `otp-${codeId}`, attempts: OTP_DELIVERY_ATTEMPTS,
        backoff: { type: 'exponential', delay: 2_000 }, removeOnComplete: true, removeOnFail: true },
    };
  }

  // Called only after commit. No Redis I/O is awaited by the HTTP request.
  // If Redis is down or the bounded fast path is full, the persisted row remains due.
  enqueueNow(codeId: number): void {
    if (!this.deliveryEnabled() || this.immediatePublishes >= MAX_IMMEDIATE_PUBLISHES) return;
    this.immediatePublishes++;
    void this.publishOne(codeId);
  }

  private async publishOne(codeId: number): Promise<void> {
    try {
      const { name, data, opts } = this.job(codeId);
      await this.queue.add(name, data, opts);
    } catch {
      this.logger.warn('Immediate OTP enqueue failed; scheduled recovery will retry');
    } finally {
      this.immediatePublishes--;
    }
  }

  // A bounded batch of committed, unsent verification rows is the durable OTP outbox.
  // The lease recovers rows after a crash or failed Redis publish; never hold DB locks across Redis I/O.
  @Cron('0 * * * * *', { name: 'otp-email-dispatch', waitForCompletion: true })
  async dispatch(): Promise<void> {
    if (!this.deliveryEnabled()) return;
    try {
      const rows = await this.db.query<{ id: number }>(`
        WITH due AS (
          SELECT id FROM verification_codes
          WHERE type = 'EMAIL_VERIFICATION' AND used_at IS NULL AND invalidated_at IS NULL
            AND delivery_payload IS NOT NULL AND delivery_next_at <= now()
            AND expires_at > now() AND delivery_attempts < $maxAttempts
          ORDER BY delivery_next_at, id LIMIT $batchSize FOR UPDATE SKIP LOCKED
        )
        UPDATE verification_codes AS code SET delivery_next_at = now() + interval '90 seconds'
        FROM due WHERE code.id = due.id RETURNING code.id
      `, { bind: { maxAttempts: OTP_DELIVERY_ATTEMPTS, batchSize: OTP_DISPATCH_BATCH }, type: QueryTypes.SELECT });
      if (!rows.length) return;
      // Stable IDs deduplicate jobs that are already waiting/active in Redis.
      // If a completed job was removed, the worker's DB guard makes a late job a no-op.
      await this.queue.addBulk(rows.map(({ id }) => this.job(id)));
    } catch {
      this.logger.warn('OTP dispatch failed; pending rows remain eligible for retry');
    }
  }

  @Cron('0 0 * * * *', { name: 'otp-expired-cleanup', waitForCompletion: true })
  async cleanupExpired(): Promise<void> {
    // Only EMAIL_VERIFICATION is in scope. Never change future password-reset policy.
    await this.db.query(`DELETE FROM verification_codes WHERE type = 'EMAIL_VERIFICATION' AND expires_at <= now()`, { type: QueryTypes.DELETE });
  }
}
