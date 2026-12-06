import { describe, expect, it } from 'vitest';
import { RefundReason, SubscriptionStatus } from './enums/subscription-status.enum.js';
import { RefundStrategyFactory } from './policies/refunds/refund-strategy.factory.js';
import type { RefundContext } from './policies/refunds/refund.types.js';

const approvedAt = new Date('2026-12-01T10:00:00.000Z');
const context = (overrides: Partial<RefundContext> = {}): RefundContext => ({
  status: SubscriptionStatus.ACTIVE,
  actor: 'CUSTOMER',
  reason: RefundReason.CUSTOMER_CANCELLATION,
  packagePrice: '100.00',
  approvedAt,
  now: new Date(approvedAt.getTime() + 12 * 60 * 60 * 1000),
  ...overrides,
});

describe('RefundStrategyFactory', () => {
  it('returns 100% for an APPROVED customer cancellation', () => {
    const quote = RefundStrategyFactory.create(context({ status: SubscriptionStatus.APPROVED })).calculate(
      context({ status: SubscriptionStatus.APPROVED }),
    );
    expect(quote).toMatchObject({ percentage: 100, amount: '100.00', status: 'PENDING' });
  });

  it('returns 100% for ACTIVE customer cancellation at exactly 24 hours', () => {
    const value = context({ now: new Date(approvedAt.getTime() + 24 * 60 * 60 * 1000) });
    expect(RefundStrategyFactory.create(value).calculate(value).amount).toBe('100.00');
  });

  it('returns 90% immediately after 24 hours and at exactly 48 hours', () => {
    for (const hours of [24 + 1 / 60, 48]) {
      const value = context({ now: new Date(approvedAt.getTime() + hours * 60 * 60 * 1000) });
      expect(RefundStrategyFactory.create(value).calculate(value).amount).toBe('90.00');
    }
  });

  it('returns no refund after 48 hours', () => {
    const value = context({ now: new Date(approvedAt.getTime() + 48 * 60 * 60 * 1000 + 1) });
    expect(RefundStrategyFactory.create(value).calculate(value)).toMatchObject({
      percentage: 0,
      amount: '0.00',
      status: 'NOT_REQUIRED',
    });
  });

  it('returns 100% for admin cancellation before first delivery', () => {
    const value = context({ actor: 'ADMIN', reason: RefundReason.ADMIN_CANCELLATION });
    expect(RefundStrategyFactory.create(value).calculate(value).amount).toBe('100.00');
  });

  it('returns 100% for automatic APPROVED deadline expiry', () => {
    const value = context({
      status: SubscriptionStatus.APPROVED,
      actor: 'SYSTEM',
      reason: RefundReason.SELECTION_DEADLINE_EXPIRED,
    });
    expect(RefundStrategyFactory.create(value).calculate(value).amount).toBe('100.00');
  });

  it('rejects a mismatch between actor and refund reason', () => {
    const value = context({ actor: 'CUSTOMER', reason: RefundReason.ADMIN_CANCELLATION });
    expect(() => RefundStrategyFactory.create(value)).toThrow();
  });
});
