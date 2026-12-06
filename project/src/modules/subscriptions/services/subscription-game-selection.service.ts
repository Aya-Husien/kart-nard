import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { availabilityError } from '../../orders/booking/booking-capacity.policy.js';
import type { AvailabilityRow } from '../../orders/types/order.types.js';
import { bookingToday } from '../../orders/booking/booking-date.policy.js';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';
import { Subscription } from '../models/subscription.model.js';
import type { FinalizeSubscriptionSelectionsDto, UpdateSubscriptionWeekSelectionDto } from '../dto/save-subscription-selections.dto.js';
import { SubscriptionGameSelectionPolicy } from '../policies/subscription-game-selection.policy.js';
import { SubscriptionsRepository } from '../repositries/subscriptions.repository.js';
import { SubscriptionGameSelectionRepository, type SelectionGameRow } from '../repositries/subscription-game-selection.repository.js';
import { toPublicUrl } from '../../media/media-url.js';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type WeekInput = { week_number: number; games: { game_id: number; quantity: number }[] };

@Injectable()
export class SubscriptionGameSelectionService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly subscriptions: SubscriptionsRepository,
    private readonly repository: SubscriptionGameSelectionRepository,
  ) {}

  
async getCatalog() {
  const games = await this.repository.catalog();

  const map = (tier: 'A' | 'B' | 'C') =>
    games[tier].map((game) => ({
      ...game,
      primary_image_url: game.primary_image_url
        ? toPublicUrl(game.primary_image_url)
        : null,
    }));

  return {
    A: map('A'),
    B: map('B'),
    C: map('C'),
  };
}

  async getSavedSelections(subscriptionId: number, customerId: number) {
    const subscription = await Subscription.findOne({ where: { id: subscriptionId, user_id: customerId } });
    if (!subscription) throw new NotFoundException('Subscription not found');
    const weeks = await this.getWeeks(subscriptionId);
    return { subscription_id: subscription.id, status: subscription.status, first_delivery_at: subscription.first_delivery_at, weeks };
  }

  async getWeeks(subscriptionId: number) {
    const rows = await this.repository.getSavedSelections(subscriptionId);
    return [1, 2, 3, 4].map((weekNumber) => {
      const selected = rows.filter((row) => row.week_number === weekNumber);
      return {
        week_number: weekNumber,
        order_id: selected[0]?.order_id ?? null,
        order_status: selected[0]?.order_status ?? null,
        scheduled_delivery_at: selected[0]?.scheduled_delivery_at ?? null,
        games: selected.map((row) => ({
          game_id: row.game_id,
          name: row.game_name,
          quantity: row.quantity,
          subscription_tier: row.subscription_tier,
          primary_image_url: row.primary_image_url ? toPublicUrl(row.primary_image_url) : null,
        })),
      };
    });
  }

  async finalize(subscriptionId: number, customerId: number, dto: FinalizeSubscriptionSelectionsDto) {
    const weeks = this.normalizeWeeks(dto.weeks);
    const firstDeliveryAt = new Date(dto.first_delivery_at);
    if (Number.isNaN(firstDeliveryAt.getTime())) throw new BadRequestException('Invalid first_delivery_at');

    return this.db.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
      const subscription = await this.subscriptions.lockById(subscriptionId, transaction);
      if (!subscription) throw new NotFoundException('Subscription not found');
      if (subscription.user_id !== customerId) throw new NotFoundException('Subscription not found');
      const now = await this.subscriptions.getDatabaseNow(transaction);
      SubscriptionGameSelectionPolicy.assertCanFinalize(subscription.status, subscription.selection_deadline_at, now);
      if (subscription.games_finalized_at) throw new ConflictException('Games have already been finalized');
      if (firstDeliveryAt.getTime() < now.getTime() + DAY_MS) {
        throw new BadRequestException({ code: 'FIRST_DELIVERY_TOO_SOON', message: 'First delivery must be at least 24 hours after game finalization' });
      }

      const pkg = await this.repository.findPackage(subscription.package_id, transaction);
      if (!pkg) throw new ConflictException('Subscription package was not found');
      // Game rows are locked in ascending ID order before tier and inventory checks.
      const ids = this.uniqueGameIds(weeks);
      const validIds = await this.repository.validGameIds(ids, transaction);
      if (validIds.length !== ids.length) {
        throw new ConflictException({ code: 'GAME_NOT_AVAILABLE_FOR_SUBSCRIPTION', message: 'One or more games are inactive or unavailable' });
      }
      const lockedGames = await this.repository.lockGames(ids, transaction);
      const gamesById = new Map(lockedGames.map((game) => [game.id, game]));
      this.assertPackageLimits(weeks, pkg.games_per_week, pkg.max_c_games, gamesById);

      // B2B customers may choose any active catalog game. Once selected,
      // attach those games to their cafe in the same transaction.
      if (subscription.cafe_id !== null) {
        await this.repository.attachGamesToCafe(subscription.cafe_id, ids, transaction);
      }

      const address = subscription.cafe_id === null
        ? dto.address?.trim()
        : await this.repository.findCafeAddress(subscription.cafe_id, transaction);
      if (!address) throw new BadRequestException({ code: 'DELIVERY_ADDRESS_REQUIRED', message: 'A valid delivery address is required' });

      await this.validateWeeklyInventory(weeks, firstDeliveryAt, gamesById, transaction);

      for (const week of weeks) {
        const scheduledAt = new Date(firstDeliveryAt.getTime() + (week.week_number - 1) * WEEK_MS);
        await this.repository.replaceWeekSelections(subscription.id, week.week_number, week.games, transaction);
        await this.repository.createWeeklyOrder({
          userId: subscription.user_id,
          subscriptionId: subscription.id,
          week: week.week_number,
          address,
          scheduledAt,
          games: week.games,
        }, transaction);
      }
      await this.repository.finalizeSubscription(subscription, firstDeliveryAt, now, transaction);
      return {
        id: subscription.id,
        status: SubscriptionStatus.ACTIVE,
        games_finalized_at: now,
        first_delivery_at: firstDeliveryAt,
        weekly_orders_created: 4,
        message: 'Game selections finalized and four weekly orders created',
      };
    });
  }

  async updateWeek(subscriptionId: number, weekNumber: number, customerId: number, dto: UpdateSubscriptionWeekSelectionDto) {
    if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 4) throw new BadRequestException('week must be between 1 and 4');
    const games = this.normalizeGames(dto.games);
    return this.db.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
      const subscription = await this.subscriptions.lockById(subscriptionId, transaction);
      if (!subscription) throw new NotFoundException('Subscription not found');
      if (subscription.user_id !== customerId) throw new NotFoundException('Subscription not found');
      if (!subscription.first_delivery_at) throw new ConflictException('Subscription delivery schedule is missing');

      // Lock order: Subscription -> Order -> OrderItems -> Games, matching OrderStatusService.
      const order = await this.repository.lockWeekOrder(subscription.id, weekNumber, transaction);
      if (!order) throw new NotFoundException('Weekly order not found');
      const now = await this.subscriptions.getDatabaseNow(transaction);
      SubscriptionGameSelectionPolicy.assertCanEdit({
        status: subscription.status,
        scheduledDeliveryAt: new Date(order.scheduled_delivery_at),
        now,
        orderStatus: order.status,
        itemStatuses: order.item_statuses,
      });

      const pkg = await this.repository.findPackage(subscription.package_id, transaction);
      if (!pkg) throw new ConflictException('Subscription package was not found');
      const week: WeekInput = { week_number: weekNumber, games };
      const ids = this.uniqueGameIds([week]);
      const validIds = await this.repository.validGameIds(ids, transaction);
      if (validIds.length !== ids.length) throw new ConflictException('One or more selected games are no longer available for this subscription');
      const lockedGames = await this.repository.lockGames(ids, transaction);
      const gamesById = new Map(lockedGames.map((game) => [game.id, game]));
      this.assertPackageLimits([week], pkg.games_per_week, pkg.max_c_games, gamesById);

      // Newly selected B2B games become part of the cafe catalog as well.
      if (subscription.cafe_id !== null) {
        await this.repository.attachGamesToCafe(subscription.cafe_id, ids, transaction);
      }
      // Exclude this order's own reservations while checking the replacement set.
      await this.validateWeeklyInventory([week], new Date(subscription.first_delivery_at), gamesById, transaction, order.id);
      await this.repository.replaceWeekSelections(subscription.id, weekNumber, games, transaction);
      const status = this.itemStatusForOrder(order.status);
      await this.repository.replaceWeeklyOrderItems(order.id, games, new Date(order.scheduled_delivery_at), status, transaction);

      return { subscription_id: subscription.id, week_number: weekNumber, order_id: order.id, games, message: 'Weekly game selection updated successfully' };
    });
  }

  private normalizeWeeks(input: WeekInput[]): WeekInput[] {
    if (input.length !== 4) throw new BadRequestException('Exactly four weekly selections are required');
    const byWeek = new Map<number, WeekInput>();
    for (const item of input) {
      if (byWeek.has(item.week_number)) throw new BadRequestException('Duplicate week_number');
      byWeek.set(item.week_number, { week_number: item.week_number, games: this.normalizeGames(item.games) });
    }
    return [1, 2, 3, 4].map((week_number) => {
      const week = byWeek.get(week_number);
      if (!week) throw new BadRequestException('Weeks 1, 2, 3 and 4 are required');
      return week;
    });
  }

  private normalizeGames(input: { game_id: number; quantity: number }[]) {
    if (!input?.length) throw new BadRequestException('Each week must contain at least one game');
    const seen = new Set<number>();
    for (const game of input) {
      if (!Number.isSafeInteger(game.game_id) || game.game_id <= 0 || !Number.isSafeInteger(game.quantity) || game.quantity <= 0) throw new BadRequestException('Invalid game_id or quantity');
      if (seen.has(game.game_id)) throw new BadRequestException('A game may appear only once per week; increase its quantity instead');
      seen.add(game.game_id);
    }
    return input.map(({ game_id, quantity }) => ({ game_id, quantity }));
  }

  private assertPackageLimits(weeks: WeekInput[], gamesPerWeek: number, maxCGames: number, gamesById: Map<number, SelectionGameRow>) {
    for (const week of weeks) {
      const total = week.games.reduce((sum, game) => sum + game.quantity, 0);
      if (total > gamesPerWeek) {
        throw new BadRequestException({ code: 'WEEKLY_GAME_QUANTITY_EXCEEDED', message: `Week ${week.week_number} cannot exceed ${gamesPerWeek} game units`, details: { week_number: week.week_number, selected_quantity: total, games_per_week: gamesPerWeek } });
      }
      const cQuantity = week.games.reduce((sum, selected) => sum + (gamesById.get(selected.game_id)?.subscription_tier === 'C' ? selected.quantity : 0), 0);
      if (cQuantity > maxCGames) {
        throw new BadRequestException({ code: 'TIER_C_QUANTITY_EXCEEDED', message: `Week ${week.week_number} cannot exceed ${maxCGames} Tier C game units`, details: { week_number: week.week_number, selected_tier_c_quantity: cQuantity, max_c_games: maxCGames } });
      }
    }
  }

  private uniqueGameIds(weeks: WeekInput[]) { return [...new Set(weeks.flatMap((week) => week.games.map((game) => game.game_id)))].sort((a, b) => a - b); }

  private async validateWeeklyInventory(weeks: WeekInput[], firstDeliveryAt: Date, gamesById: Map<number, SelectionGameRow>, transaction: Transaction, excludeOrderId?: number) {
    const today = bookingToday();
    for (const week of weeks) {
      const scheduled = new Date(firstDeliveryAt.getTime() + (week.week_number - 1) * WEEK_MS);
      const start = this.localDate(scheduled);
      const end = this.addDays(start, 7);
      const ids = week.games.map((game) => game.game_id).sort((a, b) => a - b);
      const reservations = await this.repository.availability(ids, start, end, today, transaction, excludeOrderId);
      const reservationById = new Map<number, AvailabilityRow>(
        reservations.map((row): [number, AvailabilityRow] => [row.game_id, row]),
      );
      for (const selected of week.games) {
        const game = gamesById.get(selected.game_id);
        if (!game || game.status !== 'ACTIVE') throw new ConflictException(`Game ${selected.game_id} is inactive`);
        const error = availabilityError(game, reservationById.get(game.id), selected.quantity);
        if (error) throw new ConflictException(error);
      }
    }
  }

  private itemStatusForOrder(orderStatus: string): string {
    if (orderStatus === 'CONFIRMED') return 'CONFIRMED';
    if (orderStatus === 'PROCESSING') return 'PREPARING';
    return 'PENDING';
  }
  private localDate(date: Date): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  }
  private addDays(date: string, days: number): string {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  }
}
