import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateOrderDto } from '../dto/create-order.dto.js';
import { OrderType } from '../enums/order-type.enum.js';
import { OrderInventoryService } from './order-inventory.service.js';

const tx = {} as never;
const game = { id: 5, name: 'Catan', status: 'ACTIVE', stock_quantity: 2, rented_quantity: 0 };
const purchase = (quantity = 1): CreateOrderDto =>
  ({ order_type: OrderType.PURCHASE, address: 'Damascus', items: [{ game_id: 5, quantity }] }) as CreateOrderDto;

describe('OrderInventoryService.validateAvailability (purchase)', () => {
  const repository = { lockGames: vi.fn(), getPeakReservations: vi.fn() };
  let service: OrderInventoryService;

  beforeEach(() => {
    vi.resetAllMocks();
    repository.lockGames.mockResolvedValue([game]);
    repository.getPeakReservations.mockResolvedValue(
      new Map([[5, { game_id: 5, peak_reserved: 0, active_quantity: 0, dispatched_quantity: 0 }]]),
    );
    service = new OrderInventoryService(repository as never);
  });

  it('lets anyone buy a game they never rented', async () => {
    // The mock repository has no rental-history lookup, so any such call would throw here.
    const games = await service.validateAvailability(1, purchase(), tx);
    expect(games.get(5)).toBe(game);
    expect(repository.getPeakReservations).toHaveBeenCalledTimes(1);
  });

  it('still refuses a purchase when stock is short', async () => {
    await expect(service.validateAvailability(1, purchase(3), tx)).rejects.toBeInstanceOf(ConflictException);
  });
});
