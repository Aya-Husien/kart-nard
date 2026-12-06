import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RefundReason,
  RefundStatus,
  SubscriptionStatus,
} from '../enums/subscription-status.enum.js';
import { SubscriptionExpirationService } from './subscription-expiration.service.js';

const transaction = { id: 'tx' };

describe('SubscriptionExpirationService', () => {
  let service: SubscriptionExpirationService;
  let db: { transaction: ReturnType<typeof vi.fn> };
  let repository: Record<string, ReturnType<typeof vi.fn>>;
  const now = new Date('2026-12-03T01:00:00.000Z');

  beforeEach(() => {
    db = {
      transaction: vi.fn(
        (_options: unknown, callback: (tx: unknown) => unknown) => callback(transaction),
      ),
    };
    repository = {
      getDatabaseNow: vi.fn().mockResolvedValue(now),
      lockOverdueApproved: vi.fn(),
      markExpired: vi.fn().mockResolvedValue(undefined),
    };
    service = new SubscriptionExpirationService(db as never, repository as never);
  });

  it('expires overdue APPROVED subscriptions with a full refund and no admin handler', async () => {
    const overdue = {
      id: 31,
      status: SubscriptionStatus.APPROVED,
      package_price_snapshot: '125.50',
      admin_approved_at: new Date('2026-11-30T00:00:00.000Z'),
    };
    repository.lockOverdueApproved
      .mockResolvedValueOnce([overdue])
      .mockResolvedValueOnce([]);

    const count = await service.expireOverdue();

    expect(count).toBe(1);
    expect(repository.markExpired).toHaveBeenCalledWith(
      overdue,
      {
        refundStatus: RefundStatus.PENDING,
        refundAmount: '125.50',
        refundReason: RefundReason.SELECTION_DEADLINE_EXPIRED,
        expiredAt: now,
      },
      transaction,
    );
  });

  it('does nothing when there are no overdue subscriptions', async () => {
    repository.lockOverdueApproved.mockResolvedValueOnce([]);

    await expect(service.expireOverdue()).resolves.toBe(0);
    expect(repository.markExpired).not.toHaveBeenCalled();
  });
});
