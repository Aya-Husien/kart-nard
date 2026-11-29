import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Transaction } from 'sequelize';
import type { OrderItem } from '../../order-items/models/order-item.model.js';
import type { CreateOrderDto } from '../dto/create-order.dto.js';
import { OrderType } from '../enums/order-type.enum.js';
import { OrdersRepository } from '../repositories/orders.repository.js';

const DAY_MS = 86_400_000;

@Injectable()
export class OrderInventoryService {
  constructor(private readonly repository: OrdersRepository) {}

  async validateAvailability(
    userId: number,
    dto: CreateOrderDto,
    transaction: Transaction,
  ) {
    const ids = dto.items.map((item) => item.game_id).sort((a, b) => a - b);
    // Keep game locking and reservation lookup separate under READ COMMITTED.
    const games = await this.repository.lockGames(ids, transaction);
    if (games.length !== ids.length)
      throw new NotFoundException('Game not found');
    const byId = new Map(games.map((game) => [game.id, game]));
    const reservations = await this.repository.getReservedQuantities(
      ids,
      transaction,
    );
    for (const input of dto.items) {
      const game = byId.get(input.game_id)!;
      if (game.status !== 'ACTIVE')
        throw new ConflictException(`Game ${game.id} is inactive`);
      const available =
        game.stock_quantity -
        game.rented_quantity -
        (reservations.get(game.id) ?? 0);
      if (available < input.quantity)
        throw new ConflictException(`Insufficient stock for game ${game.id}`);
    }
    if (dto.order_type === OrderType.PURCHASE) {
      const eligible = await this.repository.eligibleGameIds(
        userId,
        ids,
        transaction,
      );
      for (const id of ids) {
        if (!eligible.has(id))
          throw new ForbiddenException(
            `Complete a rental of game ${id} before purchasing it`,
          );
      }
    }
    return byId;
  }

  async deliver(item: OrderItem, transaction: Transaction): Promise<void> {
    const game = await this.lockGame(item.game_id, transaction);
    const reserved = await this.repository.getReservedQuantity(
      game.id,
      transaction,
    );
    if (game.stock_quantity - game.rented_quantity < reserved) {
      throw new ConflictException('Inventory no longer covers reservations');
    }
    if (item.item_type === OrderType.PURCHASE) {
      await this.repository.recordPurchase(game.id, item.quantity, transaction);
      return;
    }
    if (!item.rental_duration)
      throw new ConflictException('Missing rental duration');
    const start = new Date();
    const due = new Date(start.getTime() + item.rental_duration * DAY_MS);
    await this.repository.createRental(item.id, start, due, transaction);
    await this.repository.recordRental(game.id, item.quantity, transaction);
  }

  async completeRental(
    item: OrderItem,
    transaction: Transaction,
  ): Promise<void> {
    // Lock order -> item -> game -> rental -> inspection consistently.
    // Return inspections must not independently change these inventory counters.
    const game = await this.lockGame(item.game_id, transaction);
    const rental = await this.repository.lockRental(item.id, transaction);
    if (!rental?.actual_return_date)
      throw new ConflictException('Rental must be returned before completion');
    const inspection = await this.repository.lockInspection(
      rental.id,
      transaction,
    );
    if (
      !inspection ||
      inspection.good_quantity < 0 ||
      inspection.damaged_quantity < 0 ||
      inspection.good_quantity + inspection.damaged_quantity !== item.quantity
    ) {
      throw new ConflictException('A complete return inspection is required');
    }
    if (
      game.rented_quantity < item.quantity ||
      game.stock_quantity < inspection.damaged_quantity
    ) {
      throw new ConflictException('Invalid inventory counters');
    }
    await this.repository.recordReturn(
      game.id,
      item.quantity,
      inspection.damaged_quantity,
      transaction,
    );
  }

  private async lockGame(id: number, transaction: Transaction) {
    const game = await this.repository.lockGame(id, transaction);
    if (!game) throw new NotFoundException('Game not found');
    return game;
  }
}
