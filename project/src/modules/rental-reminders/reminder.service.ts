import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Cron } from '@nestjs/schedule';
import type { Queue } from 'bullmq';
import type { Transaction } from 'sequelize';
import { REMINDER_ATTEMPTS, REMINDER_JOB, REMINDER_QUEUE, REMINDER_RECOVERY, REMINDER_SCAN, remindersEnabled, type ReminderJob } from './reminder.config.js';
import { ReminderRepository } from './reminder.repository.js';
import { BOOKING_TIME_ZONE } from '../orders/booking/booking-date.policy.js';

@Injectable()
export class ReminderService {
  private readonly logger = new Logger(ReminderService.name);
  private inFlight = 0;
  private recovering = false;

  constructor(private readonly repository: ReminderRepository, @InjectQueue(REMINDER_QUEUE) private readonly queue: Queue<ReminderJob>) {
    this.queue.on('error', () => this.logger.warn('Reminder Redis connection unavailable'));
  }

  async onDelivering(itemId: number, transaction: Transaction): Promise<void> {
    if (!remindersEnabled()) return;
    const id = await this.repository.recordDelivering(itemId, transaction);
    if (id !== undefined) transaction.afterCommit(() => { this.enqueueNow(id); });
  }

  private job(id: number) {
    return { name: REMINDER_JOB, data: { reminderId: id }, opts: {
      jobId: `rental-reminder-${id}`, attempts: REMINDER_ATTEMPTS,
      backoff: { type: 'exponential' as const, delay: 5_000 }, removeOnComplete: true, removeOnFail: true,
    } };
  }

  enqueueNow(id: number): void {
    if (this.inFlight >= 16) return; // Durable outbox remains eligible for recovery.
    this.inFlight++;
    void this.publish(id);
  }

  private async publish(id: number): Promise<void> {
    try {
      const { name, data, opts } = this.job(id);
      await this.queue.add(name, data, opts);
    } catch { this.logger.warn('Reminder enqueue failed; durable recovery will retry'); }
    finally { this.inFlight--; }
  }

  @Cron('0 0 9 * * *', { name: REMINDER_SCAN, timeZone: BOOKING_TIME_ZONE, waitForCompletion: true })
  async daily(): Promise<void> {
    if (!remindersEnabled()) return;
    try {
      await this.repository.createDaily();
      await this.recover();
    } catch { this.logger.error('Daily reminder scan failed'); }
  }

  @Cron('0 * * * * *', { name: REMINDER_RECOVERY, waitForCompletion: true })
  async recover(): Promise<void> {
    if (!remindersEnabled() || this.recovering) return;
    this.recovering = true;
    try {
      const rows = await this.repository.leasePending();
      if (rows.length) await this.queue.addBulk(rows.map(({ id }) => this.job(id)));
    } catch { this.logger.warn('Reminder recovery failed; pending rows remain durable'); }
    finally { this.recovering = false; }
  }
}
