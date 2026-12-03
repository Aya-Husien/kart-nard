import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { SubscriptionExpirationService } from './subscription-expiration.service.js';

const RUN_INTERVAL_MS = 60_000;

@Injectable()
export class SubscriptionExpirationJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SubscriptionExpirationJob.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;

  constructor(private readonly expiration: SubscriptionExpirationService) {}

  onModuleInit(): void {
    // Run once on startup, then check once per minute.
    void this.runSafely();
    this.timer = setInterval(() => void this.runSafely(), RUN_INTERVAL_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async runSafely(): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      const expired = await this.expiration.expireOverdue();
      if (expired > 0) {
        this.logger.log(`Automatically expired ${expired} overdue subscription(s)`);
      }
    } catch (error) {
      this.logger.error(
        'Subscription expiration job failed; overdue subscriptions will be retried on the next run',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.running = false;
    }
  }
}
