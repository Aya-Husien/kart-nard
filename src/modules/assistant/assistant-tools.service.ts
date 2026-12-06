import { Injectable, NotFoundException } from '@nestjs/common';
import { GamesService } from '../games/services/games.service.js';
import { GAME_LEVELS } from '../games/game.model.js';
import { CategoriesService } from '../categories/categories.service.js';
import { PackagesService } from '../packages/packages.service.js';
import { StatisticsService } from '../statistics/statistics.service.js';
import { OrdersService } from '../orders/orders.service.js';
import { OrderStatus } from '../orders/enums/order-status.enum.js';
import type { OrderQueryDto } from '../orders/dto/order-query.dto.js';
import type { GameQueryDto } from '../games/dto/game-query.dto.js';
import { OrderActionsService } from './actions/order-actions.service.js';
import type { PendingAction } from './actions/order-summary.js';
import type { GameCard } from './game-card.js';
import type { GeminiToolDeclaration } from './gemini.client.js';
import {
  MAX_CARD_REASON_CHARS,
  MAX_GAME_CARDS,
  MAX_GAMES_IN_RESULT,
  MAX_ORDERS_IN_RESULT,
  MIN_POPULAR_ORDERS,
} from './assistant.constants.js';
import { cleanDataText, enumArg, intArg, numArg } from './input-guard.js';

/** Who is asking. `userId` comes from the server session only; the model can never set it. */
export interface ToolContext {
  userId?: number;
  /** Set by prepare_order; returned to the frontend next to the reply so it can show the confirm button. */
  pending?: PendingAction;
  /** Set by show_games; returned to the frontend next to the reply as game cards. */
  cards?: GameCard[];
}

type Args = Record<string, unknown>;
type Result = Record<string, unknown>;

const PERIODS = ['week', 'month', 'year', 'all'] as const;
const POPULAR_KINDS = ['rentals', 'sales', 'both'] as const;
const PACKAGE_KINDS = ['B2C', 'B2B'] as const;

const obj = (properties: Record<string, unknown>) => ({ type: 'OBJECT', properties });
const T = (type: string, description: string, extra: Record<string, unknown> = {}) => ({ type, description, ...extra });

const PUBLIC_TOOLS: GeminiToolDeclaration[] = [
  {
    name: 'search_games',
    description:
      'Search the catalogue. All filters optional and combined with AND. Use approximate filters for vague requests. Returns up to 8 games with description and specs.',
    parameters: obj({
      q: T('STRING', 'Word(s) from the game NAME (not description).'),
      category_id: T('INTEGER', 'Category id from list_categories.'),
      level_game: T('STRING', 'Difficulty', { enum: [...GAME_LEVELS] }),
      age: T('INTEGER', "Player's age: only games with min_age <= age."),
      players: T('INTEGER', 'Number of players the game must support.'),
      max_price: T('NUMBER', 'Max rental price per day, in Syrian pounds (SYP).'),
      max_duration: T('INTEGER', 'Max play duration in minutes.'),
      available_only: T('BOOLEAN', 'Only games in stock (default true).'),
    }),
  },
  {
    name: 'get_game_details',
    description: 'Full details of one game by id.',
    parameters: { ...obj({ game_id: T('INTEGER', 'Game id') }), required: ['game_id'] },
  },
  { name: 'list_categories', description: 'All game categories with id, name and description.', parameters: obj({}) },
  {
    name: 'get_popular_games',
    description: 'Most rented / most purchased games (completed orders only), aggregated across all customers.',
    parameters: obj({
      period: T('STRING', 'Time window (default all)', { enum: [...PERIODS] }),
      kind: T('STRING', 'rentals, sales or both (default rentals)', { enum: [...POPULAR_KINDS] }),
      limit: T('INTEGER', '1-10 (default 5)'),
    }),
  },
  { name: 'get_top_rated_games', description: 'Best rated games with average rating and review count.', parameters: obj({}) },
  {
    name: 'show_games',
    description:
      'Show the 1-3 games you recommend as cards under your reply (picture, rental price, stock and a rent button, all read from the database). ' +
      'Call it whenever you recommend or talk about specific games, after search_games or another game tool, best game first. ' +
      'Then do not repeat prices or stock in your text.',
    parameters: {
      ...obj({
        items: {
          type: 'ARRAY',
          description: '1-3 games, best first',
          items: obj({
            game_id: T('INTEGER', 'Game id from a game tool result'),
            reason: T('STRING', "Why it fits this customer, at most 60 characters, in the customer's language"),
          }),
        },
      }),
      required: ['items'],
    },
  },
  {
    name: 'get_packages',
    description: 'Active subscription packages with monthly price in Syrian pounds (SYP) and games per week.',
    parameters: obj({ kind: T('STRING', 'B2C (individuals) or B2B (cafes)', { enum: [...PACKAGE_KINDS] }) }),
  },
];

const PERSONAL_TOOLS: GeminiToolDeclaration[] = [
  {
    name: 'prepare_order',
    description:
      'Check a rental or purchase order and prepare it for the customer to confirm with a button. It does NOT create the order. ' +
      'Call it only after the customer gave every detail. Never guess dates, quantities or the address.',
    parameters: {
      ...obj({
        order_type: T('STRING', 'RENTAL or PURCHASE', { enum: ['RENTAL', 'PURCHASE'] }),
        items: {
          type: 'ARRAY',
          description: 'Up to 7 games',
          items: obj({
            game_id: T('INTEGER', 'Game id from search_games / get_game_details'),
            quantity: T('INTEGER', 'Copies (default 1)'),
            start_date: T('STRING', 'RENTAL only: YYYY-MM-DD, from today up to 7 days ahead'),
            rental_days: T('INTEGER', 'RENTAL only: number of days, 1-30'),
          }),
        },
        address: T('STRING', 'Delivery address written by the customer'),
        coupon_code: T('STRING', 'Optional coupon code, RENTAL only'),
        replace_pending: T('BOOLEAN', 'true ONLY when the customer asked to change the order that is waiting for confirmation. Then send the complete new order, not just the change.'),
      }),
      required: ['order_type', 'items', 'address'],
    },
  },
  {
    name: 'get_my_orders',
    description: "The signed-in customer's own latest orders (id, type, status, total, date). Takes no user identifier.",
    parameters: obj({ status: T('STRING', 'Filter by status', { enum: Object.values(OrderStatus) }) }),
  },
];

/**
 * The only door between the model and the data. Every tool: allow-lists its arguments,
 * calls an existing service (never a model/SQL directly) and returns a fixed small shape.
 */
@Injectable()
export class AssistantToolsService {
  constructor(
    private readonly games: GamesService,
    private readonly categories: CategoriesService,
    private readonly packages: PackagesService,
    private readonly statistics: StatisticsService,
    private readonly orders: OrdersService,
    private readonly actions: OrderActionsService,
  ) {}

  /** Tools the model may see. Personal tools exist only for a signed-in customer. */
  declarations(ctx: ToolContext): GeminiToolDeclaration[] {
    return ctx.userId ? [...PUBLIC_TOOLS, ...PERSONAL_TOOLS] : PUBLIC_TOOLS;
  }

  async execute(name: string, rawArgs: unknown, ctx: ToolContext): Promise<Result> {
    const args: Args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Args) : {};
    const allowed = new Set(this.declarations(ctx).map((d) => d.name));
    if (!allowed.has(name)) return { error: 'unknown_tool' };
    try {
      switch (name) {
        case 'search_games': return await this.searchGames(args);
        case 'get_game_details': return await this.gameDetails(args);
        case 'list_categories': return await this.listCategories();
        case 'get_popular_games': return await this.popularGames(args);
        case 'get_top_rated_games': return await this.topRated();
        case 'get_packages': return await this.listPackages(args);
        case 'show_games': return await this.showGames(args, ctx);
        case 'get_my_orders': return await this.myOrders(args, ctx);
        case 'prepare_order': return await this.prepareOrder(args, ctx);
        default: return { error: 'unknown_tool' };
      }
    } catch (error) {
      if (error instanceof NotFoundException) return { error: 'not_found' };
      return { error: 'temporarily_unavailable' };
    }
  }

  private async searchGames(a: Args): Promise<Result> {
    const filters: Partial<GameQueryDto> = {
      q: typeof a.q === 'string' ? cleanDataText(a.q).slice(0, 100) || undefined : undefined,
      category_id: intArg(a.category_id, 1, 1_000_000),
      level_game: enumArg(a.level_game, GAME_LEVELS),
      age: intArg(a.age, 1, 120),
      players: intArg(a.players, 1, 100),
      max_price: numArg(a.max_price, 0, 1_000_000),
      max_duration: intArg(a.max_duration, 1, 100_000),
      available: a.available_only === false ? undefined : true,
    };
    for (const key of Object.keys(filters) as (keyof GameQueryDto)[]) if (filters[key] === undefined) delete filters[key];
    const page = await this.games.findAll(filters as GameQueryDto);
    return { games: page.items.slice(0, MAX_GAMES_IN_RESULT).map((g) => this.gameCard(g, true)) };
  }

  private async gameDetails(a: Args): Promise<Result> {
    const id = intArg(a.game_id, 1, 2_147_483_647);
    if (id === undefined) return { error: 'invalid_game_id' };
    return { game: this.gameCard(await this.games.findOne(id), true) };
  }

  private gameCard(g: Record<string, any>, withDescription: boolean): Result {
    return {
      id: g.id,
      name: cleanDataText(g.name),
      ...(withDescription ? { description: cleanDataText(g.description) } : {}),
      category_id: g.category_id,
      rental_price_per_day: g.rental_price_per_day,
      purchase_price: g.purchase_price,
      available_quantity: g.available_quantity,
      min_age: g.min_age,
      level_game: g.level_game,
      min_players: g.min_players,
      max_players: g.max_players,
      play_duration_minutes: g.play_duration_minutes,
    };
  }

  /**
   * Turns the model's picks into cards for the frontend. Only the ids and the short reason come
   * from the model; everything else is read again from the database. Unknown, inactive and
   * out-of-stock games are dropped. A second call replaces the first one's cards.
   */
  private async showGames(a: Args, ctx: ToolContext): Promise<Result> {
    const picks = new Map<number, string>();
    for (const item of Array.isArray(a.items) ? a.items : []) {
      if (!item || typeof item !== 'object') continue;
      const id = intArg((item as Args).game_id, 1, 2_147_483_647);
      if (id === undefined || picks.has(id)) continue;
      picks.set(id, [...cleanDataText((item as Args).reason)].slice(0, MAX_CARD_REASON_CHARS).join('').trim());
      if (picks.size === MAX_GAME_CARDS) break;
    }
    if (!picks.size) return { error: 'invalid_game_ids' };

    const found = await Promise.all([...picks.keys()].map((id) => this.games.findOne(id).catch(() => null)));
    const cards: GameCard[] = [];
    for (const g of found) {
      if (!g || g.status !== 'ACTIVE' || !(g.available_quantity > 0)) continue;
      const image = (g.media ?? []).find((m) => m.media_type === 'IMAGE');
      cards.push({
        game_id: g.id,
        name: cleanDataText(g.name),
        image_url: image?.url ?? null,
        reason: picks.get(g.id) ?? '',
        rental_price_per_day: g.rental_price_per_day,
        purchase_price: g.purchase_price,
        available_quantity: g.available_quantity,
        min_players: g.min_players,
        max_players: g.max_players,
        play_duration_minutes: g.play_duration_minutes,
        min_age: g.min_age,
        level_game: g.level_game,
      });
    }
    ctx.cards = cards;
    return {
      shown: cards.map((c) => c.name),
      ...(cards.length < picks.size ? { not_shown: 'Some games are missing or out of stock. Do not recommend them.' } : {}),
    };
  }

  private async listCategories(): Promise<Result> {
    const rows = await this.categories.findAll();
    return { categories: rows.map((c) => ({ id: c.id, name: cleanDataText(c.name), description: cleanDataText(c.description ?? '') })) };
  }

  private async popularGames(a: Args): Promise<Result> {
    const period = enumArg(a.period, PERIODS) ?? 'all';
    const kind = enumArg(a.kind, POPULAR_KINDS) ?? 'rentals';
    const limit = intArg(a.limit, 1, 10) ?? 5;
    const res = await this.statistics.get({ period, limit: String(limit) }, ['top_games']);
    const top = (res.data['top_games'] ?? {}) as { rentals?: Record<string, unknown>[]; sales?: Record<string, unknown>[] };
    const shape = (rows: Record<string, unknown>[] = []) =>
      rows
        .filter((r) => Number(r.orders_count) >= MIN_POPULAR_ORDERS)
        .map((r) => ({ game_id: r.game_id, name: cleanDataText(r.name), times: Number(r.quantity), orders: Number(r.orders_count) }));
    return {
      period,
      ...(kind !== 'sales' ? { most_rented: shape(top.rentals) } : {}),
      ...(kind !== 'rentals' ? { most_purchased: shape(top.sales) } : {}),
    };
  }

  private async topRated(): Promise<Result> {
    const rows = await this.games.findTopRated();
    return {
      games: rows.slice(0, MAX_GAMES_IN_RESULT).map((g) => ({
        ...this.gameCard(g, false),
        rating_avg: g.rating_avg,
        rating_count: g.rating_count,
      })),
    };
  }

  private async listPackages(a: Args): Promise<Result> {
    const kind = enumArg(a.kind, PACKAGE_KINDS);
    const rows = await this.packages.findAll(kind ? { kind } : {});
    return {
      packages: rows.map((p) => ({
        name: cleanDataText(p.name),
        kind: p.kind,
        games_per_week: p.games_per_week,
        max_c_games: p.max_c_games,
        monthly_price: p.monthly_price,
      })),
    };
  }

  /** Quotes and stores a draft. The order is only created later, by the confirm button. */
  private async prepareOrder(a: Args, ctx: ToolContext): Promise<Result> {
    if (!ctx.userId) return { error: 'login_required' };
    const res = await this.actions.prepare(ctx.userId, a);
    if (!res.ok) {
      // A waiting order is shown again so the frontend can render its Confirm / Cancel buttons.
      if (res.pending) ctx.pending = res.pending;
      return {
        ok: false,
        user_message: res.user_message,
        ...(res.has_pending_order ? { has_pending_order: true, pending_summary: res.pending?.summary } : {}),
        ...(res.missing ? { still_needed: res.missing } : {}),
      };
    }
    ctx.pending = res.pending;
    return {
      ok: true,
      ...(res.replaced ? { replaced_previous_pending_order: true } : {}),
      summary: res.summary,
      next_step:
        'The order is NOT created yet. Show this summary and tell the customer to press the confirm button under the message. You cannot confirm it yourself.',
    };
  }

  /** The user id is taken from the session context, never from the model's arguments. */
  private async myOrders(a: Args, ctx: ToolContext): Promise<Result> {
    if (!ctx.userId) return { error: 'login_required' };
    const status = enumArg(a.status, Object.values(OrderStatus));
    const query = { page: 1, limit: MAX_ORDERS_IN_RESULT, ...(status ? { status } : {}) } as OrderQueryDto;
    const page = await this.orders.findAll(query, ctx.userId);
    return {
      orders: page.items.map((o) => ({
        id: o.id,
        order_type: o.order_type,
        status: o.status,
        total_amount: o.total_amount,
        created_at: o.created_at,
      })),
    };
  }
}
