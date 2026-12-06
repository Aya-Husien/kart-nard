import { BadRequestException } from '@nestjs/common';
import { RefundReason, SubscriptionStatus } from '../../enums/subscription-status.enum.js';
import type { RefundContext, RefundStrategy } from './refund.types.js';
import { FullRefundStrategy } from './full-refund.strategy.js';
import { TieredCustomerRefundStrategy } from './tiered-customer-refund.strategy.js';

const fullRefund = new FullRefundStrategy();
const tieredCustomerRefund = new TieredCustomerRefundStrategy();

/** Chooses a policy from the subscription phase first, then the acting party. */
export class RefundStrategyFactory {
  static create(context: RefundContext): RefundStrategy {
    if (context.status === SubscriptionStatus.APPROVED) {
      if (context.reason === RefundReason.SELECTION_DEADLINE_EXPIRED && context.actor !== 'SYSTEM') {
        throw new BadRequestException('Deadline expiry refunds can only be initiated by the system');
      }
      if (context.reason === RefundReason.ADMIN_CANCELLATION && context.actor !== 'ADMIN') {
        throw new BadRequestException('Admin cancellation refund requires an admin actor');
      }
      if (context.reason === RefundReason.CUSTOMER_CANCELLATION && context.actor !== 'CUSTOMER') {
        throw new BadRequestException('Customer cancellation refund requires a customer actor');
      }
      return fullRefund;
    }

    if (context.status === SubscriptionStatus.ACTIVE) {
      if (context.reason === RefundReason.ADMIN_CANCELLATION && context.actor === 'ADMIN') {
        return fullRefund;
      }
      if (context.reason === RefundReason.CUSTOMER_CANCELLATION && context.actor === 'CUSTOMER') {
        return tieredCustomerRefund;
      }
      throw new BadRequestException('Unsupported refund policy for ACTIVE subscription');
    }


    throw new BadRequestException(`Refund is not defined for subscription status ${context.status}`);
  }
}
