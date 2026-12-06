import type { RefundContext, RefundQuote, RefundStrategy } from './refund.types.js';
import { RefundStatus } from '../../enums/subscription-status.enum.js';
import { fromMinorUnits, toMinorUnits } from './refund-money.js';

export class FullRefundStrategy implements RefundStrategy {
  calculate(context: RefundContext): RefundQuote {
    const amount = toMinorUnits(context.packagePrice);
    return {
      percentage: 100,
      amount: fromMinorUnits(amount),
      status: amount === 0n ? RefundStatus.NOT_REQUIRED : RefundStatus.PENDING,
      reason: context.reason,
    };
  }
}
