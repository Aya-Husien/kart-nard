import { describe, expect, it } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';
import { SubscriptionGameSelectionPolicy } from './subscription-game-selection.policy.js';

describe('SubscriptionGameSelectionPolicy', () => {
  const now = new Date('2026-12-03T10:00:00.000Z');

  it('allows edits while the order is confirmed and all items have not started dispatch', () => {
    expect(() => SubscriptionGameSelectionPolicy.assertCanEdit({
      status: SubscriptionStatus.ACTIVE,
      scheduledDeliveryAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
      now,
      orderStatus: 'CONFIRMED',
      itemStatuses: ['CONFIRMED', 'PREPARING'],
    })).not.toThrow();
  });

  it('rejects edits when the order itself is DELIVERING', () => {
    expect(() => SubscriptionGameSelectionPolicy.assertCanEdit({
      status: SubscriptionStatus.ACTIVE,
      scheduledDeliveryAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
      now,
      orderStatus: 'DELIVERING',
      itemStatuses: ['PREPARING'],
    })).toThrow(ConflictException);
  });

  it('rejects edits when any single item is DELIVERING even if the order is PROCESSING', () => {
    expect(() => SubscriptionGameSelectionPolicy.assertCanEdit({
      status: SubscriptionStatus.ACTIVE,
      scheduledDeliveryAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
      now,
      orderStatus: 'PROCESSING',
      itemStatuses: ['PREPARING', 'DELIVERING'],
    })).toThrow(ConflictException);
  });

  it('rejects edits at exactly 24 hours before delivery', () => {
    expect(() => SubscriptionGameSelectionPolicy.assertCanEdit({
      status: SubscriptionStatus.ACTIVE,
      scheduledDeliveryAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      now,
      orderStatus: 'PENDING',
      itemStatuses: ['PENDING'],
    })).toThrow(ConflictException);
  });
});
