import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RefundStatus } from '../enums/subscription-status.enum.js';
import { SubscriptionRefundService } from './subscription-refund.service.js';

const transaction = { id: 'tx' };

describe('SubscriptionRefundService', () => {
  let service: SubscriptionRefundService;
  let repository: Record<string, ReturnType<typeof vi.fn>>;
  let subscription: Record<string, unknown>;
  const refundedAt = new Date('2026-12-05T10:00:00.000Z');

  beforeEach(() => {
    subscription = { id: 12, refund_status: RefundStatus.PENDING, refund_amount: '50000.00' };
    const db = {
      transaction: vi.fn((_o: unknown, cb: (tx: unknown) => unknown) => cb(transaction)),
    };
    repository = {
      lockById: vi.fn().mockResolvedValue(subscription),
      getDatabaseNow: vi.fn().mockResolvedValue(refundedAt),
      markRefundCompleted: vi.fn().mockResolvedValue(undefined),
    };
    service = new SubscriptionRefundService(db as never, repository as never);
  });

  it('completes a pending refund and records refunded_at', async () => {
    const result = await service.completeRefund(12);

    expect(repository.markRefundCompleted).toHaveBeenCalledWith(subscription, refundedAt, transaction);
    expect(result).toEqual({
      id: 12,
      refund_status: RefundStatus.COMPLETED,
      refund_amount: '50000.00',
      refunded_at: refundedAt,
    });
  });

  it.each([RefundStatus.NOT_REQUIRED, RefundStatus.COMPLETED])(
    'rejects a refund that is %s',
    async (status) => {
      subscription.refund_status = status;

      await expect(service.completeRefund(12)).rejects.toMatchObject({ status: 409 });
      expect(repository.markRefundCompleted).not.toHaveBeenCalled();
    },
  );

  it('returns not found for an unknown subscription', async () => {
    repository.lockById.mockResolvedValue(null);

    await expect(service.completeRefund(999)).rejects.toMatchObject({ status: 404 });
  });
});
