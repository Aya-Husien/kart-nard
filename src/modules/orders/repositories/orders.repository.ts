import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { OrderItem } from '../../order-items/models/order-item.model.js';
import type { OrderItemStatus } from '../../order-items/enums/order-item-status.enum.js';
import { Order } from '../models/order.model.js';
import type { OrderQueryDto } from '../dto/order-query.dto.js';
import { AVAILABILITY_SQL } from './availability.sql.js';
import type {
  GameRow,
  AvailabilityRequest,
  AvailabilityRow,
  InventoryRow,
  CouponRow,
  UserCouponRow,
  RentalRow,
  InspectionRow,
  PricedItem,
} from '../types/order.types.js';
import type { AddressSnapshot } from '../models/order.model.js';
import type { OrderStatus } from '../enums/order-status.enum.js';
import type { OrderType } from '../enums/order-type.enum.js';

type Bind = Record<string, string | number | boolean | Date | number[]>;

type NewOrder = {
  user_id: number;
  address_id: number | null;
  address_snapshot: AddressSnapshot;
  user_coupon_id: number | null;
  order_type: OrderType;
  status: OrderStatus;
  discount_amount: string;
  total_amount: string;
  security_deposit_total: string;
};

@Injectable()
export class OrdersRepository {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    @InjectModel(Order) private readonly orders: typeof Order,
    @InjectModel(OrderItem) private readonly items: typeof OrderItem,
  ) {}

  // All inventory writers must take game locks in ascending order for multi-game operations.
  lockGames(ids: number[], transaction: Transaction, lock = true) {
    return this.select<GameRow>(
      `SELECT id, name, status, stock_quantity, rented_quantity, purchase_price, rental_price_per_day
       FROM games WHERE id = ANY($ids::int[]) ORDER BY id${lock ? ' FOR UPDATE' : ''}`,
      { ids },
      transaction,
    );
  }

  async lockGame(id: number, transaction: Transaction) {
    const [game] = await this.select<InventoryRow>(
      'SELECT id, stock_quantity, rented_quantity FROM games WHERE id = $id FOR UPDATE',
      { id },
      transaction,
    );
    return game;
  }

  async getPeakReservations(
    requests: AvailabilityRequest[],
    today: string,
    transaction: Transaction,
  ): Promise<Map<number, AvailabilityRow>> {
    if (!requests.length) return new Map();
    const rows = await this.select<AvailabilityRow>(
      AVAILABILITY_SQL,
      { requests: JSON.stringify(requests), today },
      transaction,
    );
    return new Map(rows.map((row) => [row.game_id, row]));
  }

  async eligibleGameIds(
    userId: number,
    ids: number[],
    transaction: Transaction,
  ) {
    const rows = await this.select<{ game_id: number }>(
      `SELECT DISTINCT oi.game_id
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN rentals r ON r.order_item_id = oi.id
       JOIN return_inspections ri ON ri.rental_id = r.id
       WHERE o.user_id = $userId AND oi.game_id = ANY($ids::int[])
         AND oi.item_type = 'RENTAL' AND oi.status = 'COMPLETED'
         AND r.actual_return_date IS NOT NULL`,
      { userId, ids },
      transaction,
    );
    return new Set(rows.map((row) => row.game_id));
  }

  createOrder(data: NewOrder, transaction: Transaction): Promise<Order> {
    return this.orders.create({ ...data }, { transaction });
  }

  createItems(orderId: number, rows: PricedItem[], transaction: Transaction) {
    return this.items.bulkCreate(
      rows.map((row) => ({ ...row, order_id: orderId })),
      {
        transaction,
        returning: true,
      },
    );
  }

  findPage(query: OrderQueryDto, userId?: number) {
    return this.orders.findAndCountAll({
      attributes: [
        'id',
        'user_id',
        'order_type',
        'status',
        'total_amount',
        'discount_amount',
        'security_deposit_total',
        'subscription_id',
        'week_number',
        'scheduled_delivery_at',
        'created_at',
      ],
      where: {
        ...(userId === undefined ? {} : { user_id: userId }),
        ...(query.order_type ? { order_type: query.order_type } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      order: [['id', 'DESC']],
      limit: query.limit,
      offset: (query.page - 1) * query.limit,
      raw: true,
    });
  }

  findOrder(id: number, userId: number | undefined, transaction: Transaction) {
    return this.orders.findOne({
      where: { id, ...(userId === undefined ? {} : { user_id: userId }) },
      transaction,
    });
  }

  findItems(orderId: number, transaction: Transaction) {
    return this.items.findAll({
      where: { order_id: orderId },
      order: [['id', 'ASC']],
      transaction,
    });
  }

  findGameNames(ids: number[], transaction: Transaction) {
    return ids.length
      ? this.select<{ id: number; name: string }>(
          'SELECT id, name FROM games WHERE id = ANY($ids::int[])',
          { ids },
          transaction,
        )
      : Promise.resolve([]);
  }

  findRentals(ids: number[], transaction: Transaction) {
    return ids.length
      ? this.select<RentalRow>(
          `SELECT id, order_item_id, start_date, due_date, actual_return_date, created_at
       FROM rentals WHERE order_item_id = ANY($ids::int[])`,
          { ids },
          transaction,
        )
      : Promise.resolve([]);
  }

  lockOrder(id: number, transaction: Transaction) {
    return this.orders.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }

  lockItem(orderId: number, id: number, transaction: Transaction) {
    return this.items.findOne({
      where: { id, order_id: orderId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }

  async itemStatuses(orderId: number, transaction: Transaction) {
    const rows = await this.items.findAll({
      where: { order_id: orderId },
      attributes: ['status'],
      raw: true,
      transaction,
    });
    return rows.map((row) => row.status);
  }

  updateItem(
    item: OrderItem,
    status: OrderItemStatus,
    transaction: Transaction,
  ) {
    return item.update({ status }, { transaction });
  }

  updateOrder(order: Order, status: OrderStatus, transaction: Transaction) {
    return order.update({ status }, { transaction });
  }

  async recordPurchase(
    gameId: number,
    quantity: number,
    transaction: Transaction,
  ): Promise<void> {
    await this.db.query(
      'UPDATE games SET stock_quantity = stock_quantity - $quantity, updated_at = NOW() WHERE id = $id',
      { bind: { quantity, id: gameId }, transaction },
    );
  }

  async createRental(
    itemId: number,
    start: Date,
    due: Date,
    transaction: Transaction,
  ): Promise<void> {
    await this.db.query(
      'INSERT INTO rentals (order_item_id, start_date, due_date) VALUES ($item, $start, $due)',
      { bind: { item: itemId, start, due }, transaction },
    );
  }

  async recordRental(
    gameId: number,
    quantity: number,
    transaction: Transaction,
  ): Promise<void> {
    await this.db.query(
      'UPDATE games SET rented_quantity = rented_quantity + $quantity, updated_at = NOW() WHERE id = $id',
      { bind: { quantity, id: gameId }, transaction },
    );
  }

  async lockRental(itemId: number, transaction: Transaction) {
    const [rental] = await this.select<
      Pick<RentalRow, 'id' | 'actual_return_date'>
    >(
      'SELECT id, actual_return_date FROM rentals WHERE order_item_id = $id FOR UPDATE',
      { id: itemId },
      transaction,
    );
    return rental;
  }

  async lockInspection(rentalId: number, transaction: Transaction) {
    const [inspection] = await this.select<InspectionRow>(
      'SELECT good_quantity, damaged_quantity FROM return_inspections WHERE rental_id = $id FOR UPDATE',
      { id: rentalId },
      transaction,
    );
    return inspection;
  }

  async recordReturn(
    gameId: number,
    quantity: number,
    damaged: number,
    transaction: Transaction,
  ): Promise<void> {
    await this.db.query(
      `UPDATE games SET rented_quantity = rented_quantity - $quantity,
       stock_quantity = stock_quantity - $damaged, updated_at = NOW() WHERE id = $id`,
      { bind: { id: gameId, quantity, damaged }, transaction },
    );
  }

  async findCouponReference(
    userId: number,
    code: string,
    transaction: Transaction,
  ) {
    const [reference] = await this.select<
      Pick<UserCouponRow, 'id' | 'coupon_id'>
    >(
      'SELECT id, coupon_id FROM user_coupons WHERE user_id = $userId AND code = $code',
      { userId, code },
      transaction,
    );
    return reference;
  }

  async lockCoupon(id: number, transaction: Transaction, lock = true) {
    const [coupon] = await this.select<CouponRow>(
      `SELECT id, status, applicable_to, discount_type, discount_value, min_order_amount,
       usage_limit, valid_from, valid_until FROM coupons WHERE id = $id${lock ? ' FOR UPDATE' : ''}`,
      { id },
      transaction,
    );
    return coupon;
  }

  async lockUserCoupon(
    id: number,
    userId: number,
    code: string,
    transaction: Transaction,
    lock = true,
  ) {
    const [assigned] = await this.select<UserCouponRow>(
      `SELECT id, coupon_id, is_used, expires_at FROM user_coupons
       WHERE id = $id AND user_id = $userId AND code = $code${lock ? ' FOR UPDATE' : ''}`,
      { id, userId, code },
      transaction,
    );
    return assigned;
  }

  async countUsedCoupons(id: number, transaction: Transaction) {
    const [usage] = await this.select<{ count: string }>(
      'SELECT COUNT(*) AS count FROM user_coupons WHERE coupon_id = $id AND is_used = TRUE',
      { id },
      transaction,
    );
    return Number(usage?.count ?? 0);
  }

  /** Every item of the order, locked, in id order (lock order: Order -> OrderItem). */
  lockItems(orderId: number, transaction: Transaction) {
    return this.items.findAll({
      where: { order_id: orderId },
      order: [['id', 'ASC']],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }

  /**
   * Marks the order and all its items CANCELLED. The coupon link is cleared so the
   * coupon can be used again (orders.user_coupon_id is unique); discount_amount stays as history.
   */
  async cancelOrder(orderId: number, transaction: Transaction): Promise<void> {
    await this.db.query(
      `UPDATE order_items SET status = 'CANCELLED' WHERE order_id = $orderId`,
      { bind: { orderId }, transaction },
    );
    await this.db.query(
      `UPDATE orders SET status = 'CANCELLED', user_coupon_id = NULL, updated_at = NOW() WHERE id = $orderId`,
      { bind: { orderId }, transaction },
    );
  }

  async releaseCoupon(userCouponId: number, transaction: Transaction): Promise<void> {
    await this.db.query(
      'UPDATE user_coupons SET is_used = FALSE, used_at = NULL WHERE id = $id',
      { bind: { id: userCouponId }, transaction },
    );
  }

  async markCouponUsed(id: number, transaction: Transaction): Promise<void> {
    await this.db.query(
      'UPDATE user_coupons SET is_used = TRUE, used_at = NOW() WHERE id = $id',
      {
        bind: { id },
        transaction,
      },
    );
  }

  private select<T extends object>(
    sql: string,
    bind: Bind,
    transaction: Transaction,
  ): Promise<T[]> {
    return this.db.query<T>(sql, {
      type: QueryTypes.SELECT,
      bind,
      transaction,
    });
  }
}
