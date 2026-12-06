import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';
import type { Subscription } from '../models/subscription.model.js';
import { SubscriptionCompletionService } from './subscription-completion.service.js';

const transaction = { id: 'tx' };

describe('SubscriptionCompletionService', () => {
  let service: SubscriptionCompletionService;
  let repository: Record<string, ReturnType<typeof vi.fn>>;
  let subscription: Subscription;
  const completedAt = new Date('2026-12-03T02:00:00.000Z');

  beforeEach(() => {
    subscription = {
      id: 8,
      status: SubscriptionStatus.ACTIVE,
    } as Subscription;
    repository = {
      allWeeklyOrderItemsCompleted: vi.fn().mockResolvedValue(true),
      getDatabaseNow: vi.fn().mockResolvedValue(completedAt),
      markCompleted: vi.fn().mockResolvedValue(undefined),
    };
    service = new SubscriptionCompletionService(repository as never);
  });

  it('completes only after all four weekly orders have all items completed', async () => {
    await expect(
      service.completeIfAllWeeklyItemsCompleted(subscription, transaction as never),
    ).resolves.toBe(true);

    expect(repository.allWeeklyOrderItemsCompleted).toHaveBeenCalledWith(8, transaction);
    expect(repository.markCompleted).toHaveBeenCalledWith(
      subscription,
      completedAt,
      transaction,
    );
  });

  it('does not complete while any weekly item remains incomplete', async () => {
    repository.allWeeklyOrderItemsCompleted.mockResolvedValue(false);

    await expect(
      service.completeIfAllWeeklyItemsCompleted(subscription, transaction as never),
    ).resolves.toBe(false);
    expect(repository.markCompleted).not.toHaveBeenCalled();
  });

  it('does not run completion checks for non-active subscriptions', async () => {
    subscription.status = SubscriptionStatus.CANCELLED;

    await expect(
      service.completeIfAllWeeklyItemsCompleted(subscription, transaction as never),
    ).resolves.toBe(false);
    expect(repository.allWeeklyOrderItemsCompleted).not.toHaveBeenCalled();
  });
});
