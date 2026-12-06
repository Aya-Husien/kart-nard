import { describe, expect, it } from 'vitest';
import { SubscriptionStatus } from './enums/subscription-status.enum.js';
import { SubscriptionCancellationPolicy } from './policies/subscription-cancellation.policy.js';
import { SubscriptionTransitionPolicy } from './policies/subscription-transition.policy.js';

const now = new Date('2026-12-02T12:00:00.000Z');
const futureDeadline = new Date('2026-12-03T12:00:00.000Z');

function cancellationContext(
  overrides: Partial<Parameters<typeof SubscriptionCancellationPolicy.assertAllowed>[0]> = {},
) {
  return {
    status: SubscriptionStatus.ACTIVE,
    actor: 'CUSTOMER' as const,
    hasOrderInDeliveringStatus: false,
    hasActuallyDeliveredAnyItem: false,
    selectionDeadlineAt: futureDeadline,
    now,
    ...overrides,
  };
}

describe('SubscriptionTransitionPolicy', () => {
  it('allows the intended lifecycle transitions', () => {
    expect(() => SubscriptionTransitionPolicy.assertAllowed(SubscriptionStatus.PENDING, SubscriptionStatus.APPROVED)).not.toThrow();
    expect(() => SubscriptionTransitionPolicy.assertAllowed(SubscriptionStatus.APPROVED, SubscriptionStatus.ACTIVE)).not.toThrow();
    expect(() => SubscriptionTransitionPolicy.assertAllowed(SubscriptionStatus.ACTIVE, SubscriptionStatus.COMPLETED)).not.toThrow();
  });

  it('rejects transitions out of terminal states', () => {
    expect(() => SubscriptionTransitionPolicy.assertAllowed(SubscriptionStatus.CANCELLED, SubscriptionStatus.ACTIVE)).toThrow();
    expect(() => SubscriptionTransitionPolicy.assertAllowed(SubscriptionStatus.EXPIRED, SubscriptionStatus.ACTIVE)).toThrow();
  });
});

describe('SubscriptionCancellationPolicy', () => {
  it('allows customer cancellation before game selection while the deadline is open', () => {
    expect(() => SubscriptionCancellationPolicy.assertAllowed(cancellationContext({
      status: SubscriptionStatus.APPROVED,
      selectionDeadlineAt: futureDeadline,
    }))).not.toThrow();
  });

  it('allows active cancellation before dispatch and actual delivery', () => {
    expect(() => SubscriptionCancellationPolicy.assertAllowed(cancellationContext())).not.toThrow();
  });

  it.each(['CUSTOMER', 'ADMIN'] as const)(
    'blocks %s cancellation as soon as a weekly order is DELIVERING',
    (actor) => {
      expect(() => SubscriptionCancellationPolicy.assertAllowed(cancellationContext({
        actor,
        hasOrderInDeliveringStatus: true,
      }))).toThrow(/enters DELIVERING/);
    },
  );

  it('blocks cancellation after the first actual delivery', () => {
    expect(() => SubscriptionCancellationPolicy.assertAllowed(cancellationContext({
      actor: 'ADMIN',
      hasActuallyDeliveredAnyItem: true,
    }))).toThrow(/first actual delivery/);
  });

  it('rejects cancellation after the selection deadline in APPROVED', () => {
    expect(() => SubscriptionCancellationPolicy.assertAllowed(cancellationContext({
      status: SubscriptionStatus.APPROVED,
      selectionDeadlineAt: now,
    }))).toThrow(/deadline has expired/);
  });

  it('rejects cancellation of terminal states', () => {
    expect(() => SubscriptionCancellationPolicy.assertAllowed(cancellationContext({
      status: SubscriptionStatus.EXPIRED,
    }))).toThrow();
  });
});
