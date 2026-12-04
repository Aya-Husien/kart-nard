import { isolatedOtpTestDatabase, otpTestQueueOptions } from '../auth/otp/otp.config.js';

export const REMINDER_QUEUE = 'rental-reminders';
export const REMINDER_JOB = 'send-rental-reminder';
export const REMINDER_SCAN = 'rental-reminder-daily';
export const REMINDER_RECOVERY = 'rental-reminder-recovery';
export const REMINDER_BATCH = 100;
export const REMINDER_ATTEMPTS = 3;
export type ReminderJob = { reminderId: number };
export type ReminderKind = 'DELIVERING' | 'PICKUP' | 'RETURN';

// The full integration runner must never enqueue or deliver real customer email.
export function remindersEnabled(): boolean {
  const isolated = isolatedOtpTestDatabase();
  if (isolated) return process.env.RENTAL_REMINDER_E2E === 'YES' && Boolean(process.env.RENTAL_REMINDER_E2E_SMTP_PORT);
  return process.env.NODE_ENV !== 'test' && process.env.ENABLE_QUEUES === 'true';
}

export function reminderQueueOptions() {
  const isolated = isolatedOtpTestDatabase();
  if (!isolated) return remindersEnabled() ? {} : { prefix: 'kart-nard-reminders-disabled' };
  const opts = otpTestQueueOptions(isolated);
  return { ...opts, prefix: `kart-nard-reminders-e2e-${isolated}${remindersEnabled() ? '' : '-disabled'}` };
}
