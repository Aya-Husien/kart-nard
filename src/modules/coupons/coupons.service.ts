import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { AdminCouponsQueryDto, CouponsQueryDto } from './coupons-query.dto.js';
import { CouponsRepository } from './coupons.repository.js';
import { LOYALTY, loyaltyCron, validateLoyaltyConfig } from './loyalty.config.js';

@Injectable()
export class CouponsService {
  private readonly logger = new Logger(CouponsService.name);

  constructor(private readonly repository: CouponsRepository) {
    validateLoyaltyConfig();
  }

  @Cron(loyaltyCron(), { name: 'loyalty-coupons', timeZone: 'Asia/Damascus', waitForCompletion: true })
  async issueRewards(): Promise<void> {
    if (process.env.COUPON_JOB_ENABLED === 'false' || process.env.NODE_ENV === 'test') return;
    let issued = 0;
    try {
      for (let batch = 0; batch < LOYALTY.maxBatchesPerRun; batch++) {
        const count = await this.repository.issueBatch();
        if (count === null || count === 0) break;
        issued += count;
      }
      this.logger.log(`Loyalty coupons issued: ${issued}`);
    } catch (error) {
      this.logger.error(`Loyalty job failed after ${issued} committed rewards`,
        error instanceof Error ? error.stack : String(error));
      // A failed batch is rolled back; the next scheduled run retries uncredited orders.
    }
  }

  findMine(userId: number, query: CouponsQueryDto) {
    return this.repository.list(query, userId, true);
  }

  findAll(query: AdminCouponsQueryDto) {
    return this.repository.list(query, query.user_id, false);
  }

  async deactivate(couponId: number) {
    if (!await this.repository.deactivate(couponId)) {
      throw new NotFoundException('Loyalty coupon not found');
    }
    return { message: 'Coupon deactivated', coupon_id: couponId };
  }
}
