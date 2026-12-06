import { ConflictException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderCancelService } from './order-cancel.service.js';
import { OrderStatus } from '../enums/order-status.enum.js';
import { OrderItemStatus } from '../../order-items/enums/order-item-status.enum.js';
import { deriveOrderStatus } from '../order-policy.js';

const order = (over: Record<string, unknown> = {}) => ({
  id: 31, user_id: 28, status: OrderStatus.PENDING, subscription_id: null, user_coupon_id: null, ...over,
});
const items = (...statuses: OrderItemStatus[]) => statuses.map((status, i) => ({ id: i + 1, status }));

describe('OrderCancelService.cancel', () => {
  let repository: Record<string, ReturnType<typeof vi.fn>>;
  let queries: { findOne: ReturnType<typeof vi.fn> };
  let service: OrderCancelService;

  beforeEach(() => {
    repository = {
      lockOrder: vi.fn(), lockItems: vi.fn(), cancelOrder: vi.fn(), releaseCoupon: vi.fn(),
    };
    queries = { findOne: vi.fn().mockResolvedValue({ id: 31, status: OrderStatus.CANCELLED }) };
    const db = { transaction: vi.fn((_opts, work) => work({})) };
    service = new OrderCancelService(db as never, repository as never, queries as never);
  });

  it('lets the customer cancel their own PENDING order and returns its details', async () => {
    repository.lockOrder.mockResolvedValue(order());
    repository.lockItems.mockResolvedValue(items(OrderItemStatus.PENDING, OrderItemStatus.PENDING));

    const result = await service.cancel(31, { userId: 28 });

    expect(repository.cancelOrder).toHaveBeenCalledWith(31, {});
    expect(repository.releaseCoupon).not.toHaveBeenCalled();
    expect(queries.findOne).toHaveBeenCalledWith(31, 28);
    expect(result).toMatchObject({ status: OrderStatus.CANCELLED, message: 'Order cancelled' });
  });

  it('gives a used coupon back', async () => {
    repository.lockOrder.mockResolvedValue(order({ user_coupon_id: 5 }));
    repository.lockItems.mockResolvedValue(items(OrderItemStatus.PENDING));
    await service.cancel(31, { userId: 28 });
    expect(repository.releaseCoupon).toHaveBeenCalledWith(5, {});
  });

  it("hides someone else's order behind 404", async () => {
    repository.lockOrder.mockResolvedValue(order({ user_id: 99 }));
    await expect(service.cancel(31, { userId: 28 })).rejects.toThrow(NotFoundException);
    expect(repository.cancelOrder).not.toHaveBeenCalled();
  });

  it('refuses a customer once the order is confirmed', async () => {
    repository.lockOrder.mockResolvedValue(order());
    repository.lockItems.mockResolvedValue(items(OrderItemStatus.CONFIRMED));
    await expect(service.cancel(31, { userId: 28 })).rejects.toMatchObject({
      response: { code: 'ORDER_NOT_CANCELLABLE' },
    });
  });

  it('lets an admin cancel up to PREPARING but not once dispatched', async () => {
    repository.lockOrder.mockResolvedValue(order());
    repository.lockItems.mockResolvedValue(items(OrderItemStatus.CONFIRMED, OrderItemStatus.PREPARING));
    await service.cancel(31, { admin: true });
    expect(repository.cancelOrder).toHaveBeenCalled();
    expect(queries.findOne).toHaveBeenCalledWith(31, undefined);

    repository.cancelOrder.mockClear();
    repository.lockItems.mockResolvedValue(items(OrderItemStatus.PREPARING, OrderItemStatus.DELIVERING));
    await expect(service.cancel(31, { admin: true })).rejects.toThrow(ConflictException);
    expect(repository.cancelOrder).not.toHaveBeenCalled();
  });

  it('refuses subscription orders and orders already cancelled', async () => {
    repository.lockOrder.mockResolvedValue(order({ subscription_id: 3 }));
    await expect(service.cancel(31, { admin: true })).rejects.toMatchObject({
      response: { code: 'SUBSCRIPTION_ORDER_NOT_CANCELLABLE' },
    });
    repository.lockOrder.mockResolvedValue(order({ status: OrderStatus.CANCELLED }));
    await expect(service.cancel(31, { userId: 28 })).rejects.toMatchObject({
      response: { code: 'ORDER_ALREADY_CANCELLED' },
    });
  });
});

describe('deriveOrderStatus with CANCELLED', () => {
  it('is CANCELLED when every item is cancelled', () => {
    expect(deriveOrderStatus([OrderItemStatus.CANCELLED, OrderItemStatus.CANCELLED])).toBe(OrderStatus.CANCELLED);
  });
});
