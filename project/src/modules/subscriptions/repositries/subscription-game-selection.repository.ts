import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { AVAILABILITY_SQL } from '../../orders/repositories/availability.sql.js';
import type { Subscription } from '../models/subscription.model.js';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';

export interface SelectionPackageRow { games_per_week: number; max_c_games: number; }
export interface SelectionGameRow {
  id: number; name: string; subscription_tier: 'A' | 'B' | 'C'; status: string;
  stock_quantity: number; rented_quantity: number; rental_price_per_day: string;
}
export interface SelectionOrderRow {
  id: number; status: string; scheduled_delivery_at: Date | string;
  item_statuses: string[];
}
export interface SelectionAvailabilityRow {
  game_id: number; peak_reserved: number | string; active_quantity: number | string; dispatched_quantity: number | string;
}

@Injectable()
export class SubscriptionGameSelectionRepository {
  constructor(@InjectConnection() private readonly db: Sequelize) {}

  async findPackage(packageId: number, transaction: Transaction): Promise<SelectionPackageRow | undefined> {
    const rows = await this.db.query<SelectionPackageRow>(
      'SELECT games_per_week, max_c_games FROM packages WHERE id = $packageId FOR SHARE',
      { bind: { packageId }, transaction, type: QueryTypes.SELECT },
    );
    return rows[0];
  }

  async findCafeAddress(cafeId: number, transaction: Transaction): Promise<string | undefined> {
    const rows = await this.db.query<{ address: string }>(
      `SELECT address FROM cafes WHERE id = $cafeId AND status = 'ACTIVE' FOR SHARE`,
      { bind: { cafeId }, transaction, type: QueryTypes.SELECT },
    );
    return rows[0]?.address;
  }

async catalog(transaction?: Transaction) {
  type CatalogGame = {
    id: number;
    name: string;
    description: string;
    category_id: number;
    purchase_price: string;
    rental_price_per_day: string;
    stock_quantity: number;
    rented_quantity: number;
    status: 'ACTIVE' | 'INACTIVE';
    min_age: number;
    level_game: 'EASY' | 'MEDIUM' | 'HARD';
    min_players: number;
    max_players: number;
    play_duration_minutes: number;
    subscription_tier: 'A' | 'B' | 'C';
    created_at: Date;
    updated_at: Date;
    deleted_at: Date | null;
    primary_image_url: string | null;
  };

  const rows = await this.db.query<CatalogGame>(
    `
    SELECT
  g.*,
  m.media_url AS primary_image_url
    FROM games g
    LEFT JOIN LATERAL (
      SELECT media_url
      FROM media
      WHERE owner_type = 'GAME'
        AND owner_id = g.id
        AND is_primary = TRUE
        AND media_type = 'IMAGE'
      ORDER BY id DESC
      LIMIT 1
    ) m ON TRUE
    WHERE g.status = 'ACTIVE'
      AND g.deleted_at IS NULL
    ORDER BY
      g.subscription_tier ASC,
      g.name ASC,
      g.id ASC
    `,
    {
      transaction,
      type: QueryTypes.SELECT,
    },
  );

  return {
    A: rows.filter((game) => game.subscription_tier === 'A'),
    B: rows.filter((game) => game.subscription_tier === 'B'),
    C: rows.filter((game) => game.subscription_tier === 'C'),
  };
}

  async validGameIds(ids: number[], transaction: Transaction): Promise<number[]> {
    const rows = await this.db.query<{ id: number }>(
      `SELECT g.id FROM games g
       WHERE g.id = ANY($ids::int[]) AND g.status = 'ACTIVE' AND g.deleted_at IS NULL
       ORDER BY g.id`,
      { bind: { ids }, transaction, type: QueryTypes.SELECT },
    );
    return rows.map((row) => row.id);
  }

  /**
   * Adds selected games to the cafe catalog. The unique constraint on
   * (cafe_id, game_id) makes this operation idempotent and safe to retry.
   * Must be called inside the same transaction as subscription finalization.
   */
  async attachGamesToCafe(cafeId: number, gameIds: number[], transaction: Transaction): Promise<void> {
    if (gameIds.length === 0) return;
    await this.db.query(
      `INSERT INTO cafe_games (cafe_id, game_id)
       SELECT $cafeId, selected.game_id
       FROM unnest($gameIds::int[]) AS selected(game_id)
       ON CONFLICT (cafe_id, game_id) DO NOTHING`,
      { bind: { cafeId, gameIds }, transaction },
    );
  }

  async getSavedSelections(subscriptionId: number) {
    return this.db.query<{
      week_number: number; game_id: number; quantity: number; game_name: string;
      subscription_tier: 'A' | 'B' | 'C'; primary_image_url: string | null;
      order_id: number | null; order_status: string | null; scheduled_delivery_at: Date | null;
    }>(
      `SELECT sws.week_number, sws.game_id, sws.quantity, g.name AS game_name,
              g.subscription_tier, m.media_url AS primary_image_url,
              o.id AS order_id, o.status AS order_status, o.scheduled_delivery_at
       FROM subscription_week_selections sws
       INNER JOIN games g ON g.id = sws.game_id
       LEFT JOIN orders o ON o.subscription_id = sws.subscription_id AND o.week_number = sws.week_number
       LEFT JOIN LATERAL (
         SELECT media_url FROM media
         WHERE owner_type = 'GAME' AND owner_id = g.id
           AND is_primary = TRUE AND media_type = 'IMAGE'
         ORDER BY id DESC LIMIT 1
       ) m ON TRUE
       WHERE sws.subscription_id = $subscriptionId
       ORDER BY sws.week_number ASC, g.subscription_tier ASC, g.name ASC`,
      { bind: { subscriptionId }, type: QueryTypes.SELECT },
    );
  }

  async lockGames(ids: number[], transaction: Transaction): Promise<SelectionGameRow[]> {
    return this.db.query<SelectionGameRow>(
      `SELECT id, name, subscription_tier, status, stock_quantity, rented_quantity, rental_price_per_day
       FROM games WHERE id = ANY($ids::int[]) ORDER BY id FOR UPDATE`,
      { bind: { ids }, transaction, type: QueryTypes.SELECT },
    );
  }

  async availability(gameIds: number[], startDate: string, endDate: string, today: string, transaction: Transaction, excludeOrderId?: number) {
    const requests = gameIds.map((game_id) => ({ game_id, start_date: startDate, end_date: endDate, exclude_item_id: null, exclude_order_id: excludeOrderId ?? null }));
    return this.db.query<SelectionAvailabilityRow>(AVAILABILITY_SQL, {
      bind: { requests: JSON.stringify(requests), today }, transaction, type: QueryTypes.SELECT,
    });
  }

  async lockWeekOrder(subscriptionId: number, week: number, transaction: Transaction): Promise<SelectionOrderRow | undefined> {
    const rows = await this.db.query<SelectionOrderRow>(
      `SELECT id, status, scheduled_delivery_at
       FROM orders
       WHERE subscription_id = $subscriptionId AND week_number = $week
       FOR UPDATE`,
      { bind: { subscriptionId, week }, transaction, type: QueryTypes.SELECT },
    );
    const order = rows[0];
    if (!order) return undefined;
    const items = await this.db.query<{ status: string }>(
      'SELECT id, status FROM order_items WHERE order_id = $orderId ORDER BY id FOR UPDATE',
      { bind: { orderId: order.id }, transaction, type: QueryTypes.SELECT },
    );
    order.item_statuses = items.map((item) => item.status);
    return order;
  }

  async replaceWeekSelections(subscriptionId: number, week: number, games: { game_id: number; quantity: number }[], transaction: Transaction) {
    await this.db.query(
      'DELETE FROM subscription_week_selections WHERE subscription_id = $subscriptionId AND week_number = $week',
      { bind: { subscriptionId, week }, transaction },
    );
    await this.db.query(
      `INSERT INTO subscription_week_selections (subscription_id, week_number, game_id, quantity, created_at, updated_at)
       SELECT $subscriptionId, $week, x.game_id, x.quantity, NOW(), NOW()
       FROM jsonb_to_recordset($games::jsonb) AS x(game_id integer, quantity integer)`,
      { bind: { subscriptionId, week, games: JSON.stringify(games) }, transaction },
    );
  }

  async createWeeklyOrder(data: {
    userId: number; subscriptionId: number; week: number; address: string;
    scheduledAt: Date; games: { game_id: number; quantity: number }[];
  }, transaction: Transaction) {
    const orderRows = await this.db.query<{ id: number }>(
      `INSERT INTO orders
       (user_id, address_id, address_snapshot, user_coupon_id, subscription_id, week_number,
        scheduled_delivery_at, order_type, status, discount_amount, total_amount, created_at, updated_at)
       VALUES ($userId, NULL, $address, NULL, $subscriptionId, $week,
               $scheduledAt, 'RENTAL', 'PENDING', 0, 0, NOW(), NOW())
       RETURNING id`,
      { bind: { userId: data.userId, subscriptionId: data.subscriptionId, week: data.week, address: data.address, scheduledAt: data.scheduledAt }, transaction, type: QueryTypes.SELECT },
    );
    const orderId = orderRows[0].id;
    const start = this.localDate(data.scheduledAt);
    const end = this.addDays(start, 7);
    for (const selected of data.games) {
      await this.db.query(
        `INSERT INTO order_items
         (order_id, game_id, quantity, unit_price, item_type, rental_duration,
          requested_start_date, requested_end_date, subtotal, status)
         VALUES ($orderId, $gameId, $quantity, 0, 'RENTAL', 7, $start, $end, 0, 'PENDING')`,
        { bind: { orderId, gameId: selected.game_id, quantity: selected.quantity, start, end }, transaction },
      );
    }
    return orderId;
  }

  async replaceWeeklyOrderItems(orderId: number, games: { game_id: number; quantity: number }[],
    scheduledAt: Date, itemStatus: string, transaction: Transaction) {
    await this.db.query('DELETE FROM order_items WHERE order_id = $orderId', { bind: { orderId }, transaction });
    const start = this.localDate(scheduledAt);
    const end = this.addDays(start, 7);
    for (const selected of games) {
      await this.db.query(
        `INSERT INTO order_items
         (order_id, game_id, quantity, unit_price, item_type, rental_duration,
          requested_start_date, requested_end_date, subtotal, status)
         VALUES ($orderId, $gameId, $quantity, 0, 'RENTAL', 7, $start, $end, 0, $status)`,
        { bind: { orderId, gameId: selected.game_id, quantity: selected.quantity, start, end, status: itemStatus }, transaction },
      );
    }
  }

  async finalizeSubscription(subscription: Subscription, firstDeliveryAt: Date, finalizedAt: Date, transaction: Transaction) {
    await subscription.update({ status: SubscriptionStatus.ACTIVE, games_finalized_at: finalizedAt, first_delivery_at: firstDeliveryAt }, { transaction });
  }

  private localDate(date: Date): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  }
  private addDays(date: string, days: number): string {
    const [y, m, d] = date.split('-').map(Number);
    const result = new Date(Date.UTC(y, m - 1, d + days));
    return result.toISOString().slice(0, 10);
  }
}
