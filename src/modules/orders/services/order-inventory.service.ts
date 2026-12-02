import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Transaction } from 'sequelize';
import type { OrderItem } from '../../order-items/models/order-item.model.js';
import type { CreateOrderDto } from '../dto/create-order.dto.js';
import { OrderType } from '../enums/order-type.enum.js';
import { OrdersRepository } from '../repositories/orders.repository.js';
import { addDays, bookingToday, DAY_MS } from '../booking/booking-date.policy.js';
import { availabilityError, hasPhysicalStock } from '../booking/booking-capacity.policy.js';
import { validateCreate } from '../validators/order.validator.js';
import type { AvailabilityRequest, AvailabilityRow, InventoryRow } from '../types/order.types.js';

@Injectable()
export class OrderInventoryService {
  constructor(private readonly repository: OrdersRepository) { }

  async validateAvailability(userId: number, dto: CreateOrderDto, transaction: Transaction) {
    const ids = dto.items.map((item) => item.game_id).sort((a, b) => a - b);
    // Separate statements: READ COMMITTED must see reservations committed by a previous lock holder.
    const games = await this.repository.lockGames(ids, transaction);
    if (games.length !== ids.length) throw new NotFoundException('Game not found');
    const today = bookingToday();
    validateCreate(dto, today); // Recheck the date window after waiting for game locks.
    const byId = new Map(games.map((game) => [game.id, game]));
    const isRental = dto.order_type === OrderType.RENTAL;
    const requests: AvailabilityRequest[] = dto.items.map((item) => ({
      game_id: item.game_id,
      start_date: isRental ? item.requested_start_date! : today,
      end_date: isRental ? item.requested_end_date! : null,
      exclude_item_id: null,
    }));
    const reservations = await this.repository.getPeakReservations(requests, today, transaction);
    for (const input of dto.items) {
      const game = byId.get(input.game_id)!;
      if (game.status !== 'ACTIVE') throw new ConflictException(`Game ${game.id} is inactive`);
      this.assertCapacity(game, reservations.get(game.id), input.quantity);
    }
    if (!isRental) {
      const eligible = await this.repository.eligibleGameIds(userId, ids, transaction);
      for (const id of ids) {
        if (!eligible.has(id)) throw new ForbiddenException(`Complete a rental of game ${id} before purchasing it`);
      }
    }
    return byId;
  }

  // Dispatch may occupy stock before the requested receipt date. Recheck both the calendar
  // and physical inventory before marking a game as in transit.
  async validateDispatch(item: OrderItem, transaction: Transaction): Promise<void> {
    const game = await this.lockGame(item.game_id, transaction);
    const today = bookingToday();
    const receipt = item.requested_start_date && item.requested_start_date > today
      ? item.requested_start_date : today;
    await this.validateHandover(item, game, today, receipt, transaction);
  }

  async deliver(
    item: OrderItem,
    transaction: Transaction,
  ): Promise<void> {
    const game = await this.lockGame(item.game_id, transaction);
    const start = new Date();
    const today = bookingToday(start);

    // Prevent early rental delivery.
    if (
      item.item_type === OrderType.RENTAL &&
      item.requested_start_date &&
      today < item.requested_start_date
    ) {
      throw new ConflictException(
        'Cannot deliver before the requested start date',
      );
    }

    await this.validateHandover(
      item,
      game,
      today,
      today,
      transaction,
    );

    if (item.item_type === OrderType.PURCHASE) {
      await this.repository.recordPurchase(
        game.id,
        item.quantity,
        transaction,
      );
      return;
    }

    const due = new Date(
      start.getTime() + item.rental_duration! * DAY_MS,
    );

    await this.repository.createRental(
      item.id,
      start,
      due,
      transaction,
    );

    await this.repository.recordRental(
      game.id,
      item.quantity,
      transaction,
    );
  }

  private async validateHandover(
    item: OrderItem, game: InventoryRow, today: string, receipt: string, transaction: Transaction,
  ): Promise<void> {
    const isRental = item.item_type === OrderType.RENTAL;
    if (isRental && (!item.requested_start_date || !item.requested_end_date || !item.rental_duration)) {
      throw new ConflictException('Rental booking dates or duration are missing');
    }
    const requests: AvailabilityRequest[] = [{
      game_id: game.id,
      start_date: today,
      end_date: isRental ? addDays(receipt, item.rental_duration!) : null,
      exclude_item_id: item.id,
    }];
    const reservations = await this.repository.getPeakReservations(requests, today, transaction);
    const reserved = reservations.get(game.id);
    this.assertCapacity(game, reserved, item.quantity);
    // A predicted return is not physical stock; never dispatch/deliver a copy still out or in transit.
    if (!hasPhysicalStock(game, reserved!, item.quantity)) {
      throw new ConflictException(`Game ${game.id} is not physically available for delivery`);
    }
  }

  private assertCapacity(game: InventoryRow, reservation: AvailabilityRow | undefined, quantity: number): void {
    const error = availabilityError(game, reservation, quantity);
    if (error) throw new ConflictException(error);
  }

  async completeRental(item: OrderItem, transaction: Transaction): Promise<void> {
    // Preserve lock order: order -> item -> game -> rental -> inspection.
    const game = await this.lockGame(item.game_id, transaction);
    const rental = await this.repository.lockRental(item.id, transaction);
    if (!rental?.actual_return_date) throw new ConflictException('Rental must be returned before completion');
    const inspection = await this.repository.lockInspection(rental.id, transaction);
    if (!inspection || inspection.good_quantity < 0 || inspection.damaged_quantity < 0 ||
      inspection.good_quantity + inspection.damaged_quantity !== item.quantity) {
      throw new ConflictException('A complete return inspection is required');
    }
    if (game.rented_quantity < item.quantity || game.stock_quantity < game.rented_quantity) {
      throw new ConflictException('Invalid inventory counters');
    }
    // Actual damage can reduce capacity below previously promised bookings. Record it truthfully;
    // future dispatch/booking checks will fail closed until the shortage is resolved.
    await this.repository.recordReturn(game.id, item.quantity, inspection.damaged_quantity, transaction);
  }

  private async lockGame(id: number, transaction: Transaction) {
    const game = await this.repository.lockGame(id, transaction);
    if (!game) throw new NotFoundException('Game not found');
    return game;
  }
}
