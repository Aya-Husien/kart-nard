import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from '../auth/auth.module.js';
import { ReminderRepository } from './reminder.repository.js';
import { ReminderService } from './reminder.service.js';
import { ReminderEmailProcessor } from './reminder-email.processor.js';
import { REMINDER_QUEUE, reminderQueueOptions } from './reminder.config.js';

@Module({
  imports: [AuthModule, BullModule.registerQueueAsync({ name: REMINDER_QUEUE, useFactory: reminderQueueOptions })],
  providers: [ReminderRepository, ReminderService, ReminderEmailProcessor],
  exports: [ReminderService],
})
export class RentalRemindersModule {}
