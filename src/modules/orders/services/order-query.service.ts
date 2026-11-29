import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import type { OrderQueryDto } from '../dto/order-query.dto.js';
import { OrderType } from '../enums/order-type.enum.js';
import { itemData, orderData, orderSummary } from '../mappers/order.mapper.js';
import { OrdersRepository } from '../repositories/orders.repository.js';
import { validateId } from '../validators/order.validator.js';

@Injectable()
export class OrderQueryService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: OrdersRepository,
  ) { }

  async findAll(query: OrderQueryDto, userId?: number) {
    const { rows, count } = await this.repository.findPage(query, userId);
    return {
      message: 'Orders retrieved successfully',
      items: rows.map((order) => orderSummary(order, userId === undefined)),
      total: count,
      page: query.page,
      limit: query.limit,
    };
  }

  async findOne(id: number, userId?: number) {
    validateId(id);
    return this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ },
      async (transaction) => {
        const order = await this.repository.findOrder(id, userId, transaction);
        if (!order) throw new NotFoundException('Order not found');
        const items = await this.repository.findItems(id, transaction);
        const gameIds = [...new Set(items.map((item) => item.game_id))];
        const rentals =
          order.order_type === OrderType.RENTAL
            ? await this.repository.findRentals(
              items.map((item) => item.id),
              transaction,
            )
            : [];
            
        const games = await this.repository.findGameNames(gameIds, transaction);
        const names = new Map(games.map((game) => [game.id, game.name]));
        const byItem = new Map(
          rentals.map((rental) => [rental.order_item_id, rental]),
        );
        return {
          message: 'Order retrieved successfully',
          ...orderData(order),
          items: items.map((item) =>
            itemData(
              item,
              names.get(item.game_id) ?? null,
              byItem.get(item.id) ?? null,
            ),
          ),
        };
      },
    );
  }
}
