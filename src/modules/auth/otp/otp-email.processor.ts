import { Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { MailService } from '../mail.service.js';
import { OtpCrypto } from './otp.crypto.js';
import { OTP_DELIVERY_ATTEMPTS, OTP_JOB, OTP_QUEUE, OTP_MAX_ATTEMPTS } from './otp.config.js';
import type { OtpJobData } from './otp-delivery.service.js';

type Delivery = { user_id: number; code_hash: string; delivery_payload: string; email: string; delivery_attempts: number };

@Processor(OTP_QUEUE, { concurrency: 2 })
export class OtpEmailProcessor extends WorkerHost {
  private readonly logger = new Logger(OtpEmailProcessor.name);
  constructor(@InjectConnection() private readonly db: Sequelize, private readonly crypto: OtpCrypto, private readonly mail: MailService) { super(); }

  async process(job: Job<OtpJobData>): Promise<void> {
    const codeId = job.data.codeId;
    if (job.name !== OTP_JOB || !Number.isSafeInteger(codeId) || codeId <= 0) throw new Error('Invalid OTP delivery job');
    // Single guarded claim reads the recipient and increments the durable attempt count.
    // A delayed/retried job never uses an OTP embedded in Redis.
    const [row] = await this.db.query<Delivery>(`
      UPDATE verification_codes AS code SET delivery_attempts = code.delivery_attempts + 1
      FROM users AS u WHERE code.id = $codeId AND u.id = code.user_id
        AND code.type = 'EMAIL_VERIFICATION' AND code.used_at IS NULL AND code.invalidated_at IS NULL
        AND code.expires_at > now() AND code.attempts < $maxVerificationAttempts AND code.delivery_payload IS NOT NULL
        AND code.delivery_attempts < $maxAttempts AND u.status IN ('INACTIVE', 'ACTIVE') AND u.email_verified_at IS NULL
      RETURNING code.user_id, code.code_hash, code.delivery_payload, code.delivery_attempts, u.email
    `, { bind: { codeId, maxAttempts: OTP_DELIVERY_ATTEMPTS, maxVerificationAttempts: OTP_MAX_ATTEMPTS }, type: QueryTypes.SELECT });
    if (!row) return;
    try {
      const otp = this.crypto.open(row.user_id, row.code_hash, row.delivery_payload);
      await this.mail.sendVerificationCode(row.email, otp);
    } catch {
      if (row.delivery_attempts >= OTP_DELIVERY_ATTEMPTS) {
        await this.clearPayload(codeId);
        this.logger.warn('OTP delivery exhausted retries; user can request another code');
      }
      throw new Error('OTP email delivery failed');
    }
    // If SMTP accepted the message but this acknowledgment fails, retry can send a duplicate.
    // SMTP cannot provide an exactly-once transactional guarantee. No DB lock is held during SMTP.
    await this.clearPayload(codeId);
  }

  private async clearPayload(codeId: number): Promise<void> {
    await this.db.query(`UPDATE verification_codes SET delivery_payload = NULL, delivery_next_at = NULL WHERE id = $codeId`, { bind: { codeId }, type: QueryTypes.UPDATE });
  }

  @OnWorkerEvent('error')
  onError(): void { this.logger.warn('OTP worker connection or execution error'); }
}
