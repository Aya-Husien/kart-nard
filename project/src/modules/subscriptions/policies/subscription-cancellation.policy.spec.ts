import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';
import { SubscriptionCancellationPolicy } from './subscription-cancellation.policy.js';

describe('SubscriptionCancellationPolicy', () => {
  const base = {
    status: SubscriptionStatus.PENDING,
    actor: 'CUSTOMER' as const,
    hasOrderInDeliveringStatus: false,
    hasActuallyDeliveredAnyItem: false,
    selectionDeadlineAt: null,
    now: new Date(),
  };

  it('allows customer cancellation while PENDING', () => {
    expect(() => SubscriptionCancellationPolicy.assertAllowed(base)).not.toThrow();
  });

  it('does not allow admin cancellation while PENDING', () => {
    expect(() => SubscriptionCancellationPolicy.assertAllowed({ ...base, actor: 'ADMIN' })).toThrow(ConflictException);
  });

  it('does not allow system cancellation through the cancellation policy', () => {
    expect(() => SubscriptionCancellationPolicy.assertAllowed({ ...base, actor: 'SYSTEM' })).toThrow(ForbiddenException);
  });
});
