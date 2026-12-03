import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';
import { SubscriptionRejectionService } from './subscription-rejection.service.js';

const transaction = { id: 'tx' };

describe('SubscriptionRejectionService', () => {
  let service: SubscriptionRejectionService;
  let db: { transaction: ReturnType<typeof vi.fn> };
  let repository: Record<string, ReturnType<typeof vi.fn>>;
  let subscription: Record<string, unknown>;
  const rejectedAt = new Date('2026-12-03T01:00:00.000Z');

  beforeEach(() => {
    subscription = { id: 12, status: SubscriptionStatus.PENDING };
    db = {
      transaction: vi.fn(
        (_options: unknown, callback: (tx: unknown) => unknown) => callback(transaction),
      ),
    };
    repository = {
      lockById: vi.fn().mockResolvedValue(subscription),
      getDatabaseNow: vi.fn().mockResolvedValue(rejectedAt),
      markRejected: vi.fn().mockResolvedValue(undefined),
    };
    service = new SubscriptionRejectionService(db as never, repository as never);
  });

  it('rejects a pending subscription and records the admin handler', async () => {
    const result = await service.reject(12, 4);

    expect(repository.lockById).toHaveBeenCalledWith(12, transaction);
    expect(repository.markRejected).toHaveBeenCalledWith(
      subscription,
      4,
      rejectedAt,
      transaction,
    );
    expect(result).toEqual({
      id: 12,
      status: SubscriptionStatus.REJECTED,
      handled_by: 4,
      rejected_at: rejectedAt,
    });
  });

  it('does not reject a subscription after approval', async () => {
    subscription.status = SubscriptionStatus.APPROVED;

    await expect(service.reject(12, 4)).rejects.toMatchObject({ status: 409 });
    expect(repository.markRejected).not.toHaveBeenCalled();
  });

  it('returns not found for an unknown subscription', async () => {
    repository.lockById.mockResolvedValue(null);

    await expect(service.reject(999, 4)).rejects.toMatchObject({ status: 404 });
  });
});
