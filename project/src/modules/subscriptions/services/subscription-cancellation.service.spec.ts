import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  RefundReason,
  SubscriptionStatus,
} from '../enums/subscription-status.enum.js';
import type { Subscription } from '../models/subscription.model.js';
import type { SubscriptionsRepository } from '../repositries/subscriptions.repository.js';
import { SubscriptionCancellationService } from './subscription-cancellation.service.js';

function setup(
  orders: Array<{
    id: number;
    status: string;
    has_dispatch_started: boolean;
    has_delivered_item: boolean;
  }> = [],
) {
  const transaction = {};
  const subscription = {
    id: 31,
    user_id: 7,
    status: SubscriptionStatus.ACTIVE,
    package_price_snapshot: '100.00',
    admin_approved_at: new Date(Date.now() - 60 * 60 * 1000),
    selection_deadline_at: new Date('2026-12-05T00:00:00.000Z'),
  } as Subscription;

  const repository = {
    lockById: vi.fn().mockResolvedValue(subscription),
    getDatabaseNow: vi.fn().mockImplementation(async () => new Date()),
    lockOrdersForCancellation: vi.fn().mockResolvedValue(orders),
    cancel: vi.fn().mockResolvedValue(undefined),
  } as unknown as SubscriptionsRepository;

  const db = {
    transaction: vi.fn(
      async (
        _options: unknown,
        callback: (tx: unknown) => Promise<unknown>,
      ) => callback(transaction),
    ),
  };

  return {
    service: new SubscriptionCancellationService(db as never, repository),
    repository,
  };
}

describe('SubscriptionCancellationService', () => {

  it('allows the customer to cancel a PENDING subscription without a refund or order locks', async () => {
    const { service, repository } = setup();
    const pendingSubscription = {
      id: 31,
      user_id: 7,
      status: SubscriptionStatus.PENDING,
      package_price_snapshot: '100.00',
      admin_approved_at: null,
      selection_deadline_at: null,
    } as Subscription;
    vi.mocked(repository.lockById).mockResolvedValue(pendingSubscription);

    const result = await service.cancelByCustomer(31, 7);

    expect(repository.lockOrdersForCancellation).not.toHaveBeenCalled();
    expect(repository.cancel).toHaveBeenCalledWith(
      pendingSubscription,
      expect.objectContaining({
        handledBy: null,
        refundStatus: 'NOT_REQUIRED',
        refundAmount: '0.00',
        refundReason: null,
      }),
      expect.anything(),
    );
    expect(result).toEqual(expect.objectContaining({
      status: SubscriptionStatus.CANCELLED,
      refund_status: 'NOT_REQUIRED',
      refund_amount: '0.00',
      refund_reason: null,
    }));
  });

  it('does not allow an admin to cancel a PENDING subscription; admin must reject it', async () => {
    const { service, repository } = setup();
    const pendingSubscription = {
      id: 31,
      user_id: 7,
      status: SubscriptionStatus.PENDING,
      package_price_snapshot: '100.00',
      admin_approved_at: null,
      selection_deadline_at: null,
    } as Subscription;
    vi.mocked(repository.lockById).mockResolvedValue(pendingSubscription);

    await expect(service.cancelByAdmin(31, 99)).rejects.toThrow(/only be cancelled by its customer/);
    expect(repository.lockOrdersForCancellation).not.toHaveBeenCalled();
    expect(repository.cancel).not.toHaveBeenCalled();
  });

  it.each(['CUSTOMER', 'ADMIN'] as const)(
    'does not cancel or calculate a refund for %s when a weekly order is DELIVERING',
    async (actor) => {
      const { service, repository } = setup([
        {
          id: 101,
          status: 'DELIVERING',
          has_dispatch_started: true,
          has_delivered_item: false,
        },
      ]);

      const action =
        actor === 'CUSTOMER'
          ? service.cancelByCustomer(31, 7)
          : service.cancelByAdmin(31, 99);

      await expect(action).rejects.toThrow(/enters DELIVERING/);
      expect(repository.cancel).not.toHaveBeenCalled();
    },
  );

  it('blocks cancellation when only one item has started dispatch even if the aggregate order is still PROCESSING', async () => {
    const { service, repository } = setup([
      {
        id: 101,
        status: 'PROCESSING',
        has_dispatch_started: true,
        has_delivered_item: false,
      },
    ]);

    await expect(service.cancelByCustomer(31, 7)).rejects.toThrow(/enters DELIVERING/);
    expect(repository.cancel).not.toHaveBeenCalled();
  });

  it('blocks cancellation after an order item has been physically delivered', async () => {
    const { service, repository } = setup([
      {
        id: 101,
        status: 'DELIVERED',
        has_dispatch_started: false,
        has_delivered_item: true,
      },
    ]);

    await expect(service.cancelByAdmin(31, 99)).rejects.toThrow(/first actual delivery/);
    expect(repository.cancel).not.toHaveBeenCalled();
  });

  it('does not allow a customer to cancel another customer subscription', async () => {
    const { service, repository } = setup();

    await expect(service.cancelByCustomer(31, 8)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(repository.lockOrdersForCancellation).not.toHaveBeenCalled();
    expect(repository.cancel).not.toHaveBeenCalled();
  });

  it('records a tiered customer refund when cancellation is still allowed', async () => {
    const { service, repository } = setup([
      {
        id: 101,
        status: 'PROCESSING',
        has_dispatch_started: false,
        has_delivered_item: false,
      },
    ]);

    const result = await service.cancelByCustomer(31, 7);

    expect(repository.cancel).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        handledBy: null,
        refundReason: RefundReason.CUSTOMER_CANCELLATION,
        refundStatus: 'PENDING',
        refundAmount: '100.00',
      }),
      expect.anything(),
    );
    expect(result.status).toBe(SubscriptionStatus.CANCELLED);
  });
});
