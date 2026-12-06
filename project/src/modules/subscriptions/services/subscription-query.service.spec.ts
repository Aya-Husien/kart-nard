import { describe, expect, it, vi } from 'vitest';
import { SubscriptionQueryService } from './subscription-query.service.js';

const subscription = (id: number) => ({ id, status: 'PENDING' });

describe('SubscriptionQueryService', () => {
  it('returns all statuses to admins with cursor pagination', async () => {
    const rows = Array.from({ length: 21 }, (_, index) => subscription(100 - index));
    const repository = { listForAdmin: vi.fn().mockResolvedValue(rows) };
    const service = new SubscriptionQueryService(repository as any);

    const result = await service.listForAdmin({ status: undefined, cursor: 150, limit: 20 });

    expect(repository.listForAdmin).toHaveBeenCalledWith({
      status: undefined,
      cursor: 150,
      limit: 21,
    });
    expect(result.items).toHaveLength(20);
    expect(result.next_cursor).toBe(81);
    expect(result.has_more).toBe(true);
  });

  it('returns the authenticated user subscriptions without accepting a user id from the request', async () => {
    const items = [subscription(9), subscription(4)];
    const repository = { listMine: vi.fn().mockResolvedValue(items) };
    const service = new SubscriptionQueryService(repository as any);

    await expect(service.getMine(17)).resolves.toEqual({ items });
    expect(repository.listMine).toHaveBeenCalledWith(17);
  });
});

describe('SubscriptionQueryService.getForAdmin', () => {
  it('returns the subscription with its four weeks', async () => {
    const repository = { findOneForAdmin: vi.fn().mockResolvedValue({ id: 5, status: 'ACTIVE', customer_name: 'Aya', cafe_name: null }) };
    const weeks = [1, 2, 3, 4].map((week_number) => ({ week_number, games: [] }));
    const selections = { getWeeks: vi.fn().mockResolvedValue(weeks) };
    const service = new SubscriptionQueryService(repository as any, selections as any);

    await expect(service.getForAdmin(5)).resolves.toEqual({
      id: 5, status: 'ACTIVE', customer_name: 'Aya', cafe_name: null, weeks,
    });
    expect(selections.getWeeks).toHaveBeenCalledWith(5);
  });

  it('returns 404 for an unknown subscription', async () => {
    const repository = { findOneForAdmin: vi.fn().mockResolvedValue(undefined) };
    const selections = { getWeeks: vi.fn() };
    const service = new SubscriptionQueryService(repository as any, selections as any);

    await expect(service.getForAdmin(99)).rejects.toMatchObject({ status: 404 });
    expect(selections.getWeeks).not.toHaveBeenCalled();
  });
});
