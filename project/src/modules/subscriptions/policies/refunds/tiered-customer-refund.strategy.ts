import { BadRequestException } from '@nestjs/common';
import { RefundStatus } from '../../enums/subscription-status.enum.js';
import type { RefundContext, RefundQuote, RefundStrategy } from './refund.types.js';
import { fromMinorUnits, percentageOf, toMinorUnits } from './refund-money.js';

const HOUR_MS = 60 * 60 * 1000;

export class TieredCustomerRefundStrategy implements RefundStrategy {
  calculate(context: RefundContext): RefundQuote {
    if (!context.approvedAt) {
      throw new BadRequestException('Approved timestamp is required for ACTIVE cancellation');
    }

    const elapsedMs = context.now.getTime() - context.approvedAt.getTime();
    if (elapsedMs < 0) {
      throw new BadRequestException('Cancellation time cannot be earlier than approval');
    }

    const elapsedHours = elapsedMs / HOUR_MS;
    const percentage: 0 | 90 | 100 =
      elapsedHours <= 24 ? 100 : elapsedHours <= 48 ? 90 : 0;
    const amount = percentageOf(toMinorUnits(context.packagePrice), percentage);

    return {
      percentage,
      amount: fromMinorUnits(amount),
      status: amount === 0n ? RefundStatus.NOT_REQUIRED : RefundStatus.PENDING,
      reason: context.reason,
    };
  }
}
