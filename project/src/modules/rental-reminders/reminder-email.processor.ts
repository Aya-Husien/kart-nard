import { Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { MailService } from '../auth/mail.service.js';
import { REMINDER_JOB, REMINDER_QUEUE, remindersEnabled, type ReminderJob } from './reminder.config.js';
import { ReminderRepository } from './reminder.repository.js';
import { reminderEmail } from './reminder-message.js';

@Processor(REMINDER_QUEUE, { concurrency: 2 })
export class ReminderEmailProcessor extends WorkerHost {
  private readonly logger = new Logger(ReminderEmailProcessor.name);
  constructor(private readonly repository: ReminderRepository, private readonly mail: MailService) { super(); }

  async process(job: Job<ReminderJob>): Promise<void> {
    if (!remindersEnabled()) return;
    const id = job.data.reminderId;
    if (job.name !== REMINDER_JOB || !Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid rental reminder job');
    const row = await this.repository.claim(id);
    if (!row) return;
    try {
      const { subject, text } = reminderEmail(row);
      await this.mail.sendRentalReminder(row.email, subject, text);
    } catch {
      await this.repository.failed(row);
      throw new Error('Rental reminder delivery failed');
    }
    // SMTP is at-least-once: a crash after acceptance but before this write can duplicate email.
    await this.repository.sent(row);
  }

  @OnWorkerEvent('error')
  onError(): void { this.logger.warn('Rental reminder worker error'); }
}
