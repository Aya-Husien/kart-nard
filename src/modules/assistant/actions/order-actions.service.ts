import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { GamesService } from '../../../games/services/games.service.js';
import { addDays, bookingToday, MAX_ADVANCE_DAYS, MAX_RENTAL_DAYS, dateDay } from '../../orders/booking/booking-date.policy.js';
import type { CreateOrderDto } from '../../orders/dto/create-order.dto.js';
import { OrderType } from '../../orders/enums/order-type.enum.js';
import { decimal } from '../../orders/order-policy.js';
import { OrdersService } from '../../orders/orders.service.js';
import { OrderCouponService } from '../../orders/services/order-coupon.service.js';
import { OrderInventoryService } from '../../orders/services/order-inventory.service.js';
import { OrderPricingService } from '../../orders/services/order-pricing.service.js';
import { validateCreate } from '../../orders/validators/order.validator.js';
import { cleanText, enumArg, intArg } from '../input-guard.js';
import { DraftStore, DraftStoreUnavailable, DRAFT_TTL_SECONDS, type OrderDraft } from './draft.store.js';
import { BUSY_MESSAGE, friendlyMessage, GENERIC_FAILURE, PENDING_ORDER_MESSAGE } from './friendly-errors.js';
import type { OrderSummary, PendingAction } from './order-summary.js';

const MAX_ITEMS = 7;
const MAX_QUANTITY = 20;
const COUPON_PATTERN = /^[A-Za-z0-9_-]{2,50}$/;

type Args = Record<string, unknown>;
const isTrue = (v: unknown): boolean => v === true;

export interface PrepareResult {
  ok: boolean;
  /** True when the customer must first confirm or cancel an order they already prepared. */
  has_pending_order?: boolean;
  /** True when the new draft took the place of the one the customer wanted to change. */
  replaced?: boolean;
  /** Friendly text the model passes on to the customer (never a raw error). */
  user_message?: string;
  /** Facts the model must still ask the customer for. */
  missing?: string[];
  summary?: OrderSummary;
  pending?: PendingAction;
}

export interface ConfirmResult {
  status: 'created' | 'failed' | 'expired';
  message: string;
  order?: { id: number; status: string; total_amount: number };
}

/** Thrown inside the dry-run transaction so that nothing is ever saved while quoting. */
class DryRunDone extends Error {
  constructor(readonly summary: OrderSummary) { super('dry run'); }
}

@Injectable()
export class OrderActionsService {
  private readonly logger = new Logger(OrderActionsService.name);

  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly games: GamesService,
    private readonly orders: OrdersService,
    private readonly inventory: OrderInventoryService,
    private readonly pricing: OrderPricingService,
    private readonly coupons: OrderCouponService,
    private readonly drafts: DraftStore,
  ) {}

  /**
   * Checks an order exactly like creating it would (stock, dates, coupon, purchase rule) inside a
   * transaction that is always rolled back, then keeps it as a draft for the confirm button.
   */
  async prepare(userId: number, args: Args): Promise<PrepareResult> {
    // One pending order per customer. A new one may only take its place when the customer asked to change it.
    const replace = isTrue(args.replace_pending);
    let existing: Awaited<ReturnType<DraftStore['peek']>>;
    try {
      existing = await this.drafts.peek(userId);
    } catch {
      return { ok: false, user_message: BUSY_MESSAGE };
    }
    if (existing && !replace) return this.alreadyPending(existing.draft, existing.expires_in_seconds);

    const parsed = this.parse(args);
    if ('error' in parsed) return { ok: false, user_message: parsed.error, missing: parsed.missing };
    const dto = parsed.dto;

    const names = new Map<number, string>();
    for (const item of dto.items) {
      try {
        names.set(item.game_id, (await this.games.findOne(item.game_id)).name);
      } catch {
        return { ok: false, user_message: 'ما لقيت واحدة من الألعاب يلي ذكرتها. خليني أبحثلك عنها بالاسم.' };
      }
    }

    try {
      validateCreate(dto);
      const summary = await this.quote(userId, dto, names);
      let draft = existing && replace
        ? await this.drafts.replace(userId, existing.draft.draft_id, dto, summary)
        : null;
      const replaced = draft !== null;
      // Nothing to replace any more (confirmed/cancelled/expired meanwhile): save as a normal new draft.
      draft ??= await this.drafts.save(userId, dto, summary);
      if (!draft) {
        // Another request saved a draft for this customer while we were checking.
        const winner = await this.drafts.peek(userId);
        return winner
          ? this.alreadyPending(winner.draft, winner.expires_in_seconds)
          : { ok: false, user_message: BUSY_MESSAGE };
      }
      return {
        ok: true,
        ...(replaced ? { replaced: true } : {}),
        summary,
        pending: { draft_id: draft.draft_id, expires_in_seconds: DRAFT_TTL_SECONDS, summary },
      };
    } catch (error) {
      if (error instanceof DraftStoreUnavailable) return { ok: false, user_message: BUSY_MESSAGE };
      this.log('prepare', error);
      return { ok: false, user_message: friendlyMessage(error, names) };
    }
  }

  /** Shows the waiting draft again (so the frontend can render its buttons) instead of making a new one. */
  private alreadyPending(draft: OrderDraft, expiresIn: number): PrepareResult {
    return {
      ok: false,
      has_pending_order: true,
      user_message: PENDING_ORDER_MESSAGE,
      pending: { draft_id: draft.draft_id, expires_in_seconds: expiresIn, summary: draft.summary },
    };
  }

  /** Runs only when the customer presses the confirm button. Uses the stored draft, never model text. */
  async confirm(userId: number, draftId: string): Promise<ConfirmResult> {
    let draft: OrderDraft | null;
    try {
      draft = await this.drafts.take(userId, draftId);
    } catch {
      return { status: 'failed', message: BUSY_MESSAGE };
    }
    if (!draft) {
      return {
        status: 'expired',
        message: 'انتهت مهلة تأكيد هالطلب (10 دقايق) أو انلغى 🙏 احكي مع كريم من جديد وبجهّزلك الطلب بثواني.',
      };
    }
    const names = new Map(draft.summary.items.map((i) => [i.game_id, i.name] as const));
    try {
      const created = await this.orders.create(userId, draft.order);
      return {
        status: 'created',
        message: `تم تأكيد طلبك رقم ${created.id} 🎉 فيك تتابع حالته من طلباتك.`,
        order: { id: created.id, status: created.status, total_amount: created.total_amount },
      };
    } catch (error) {
      this.log('confirm', error);
      const message = friendlyMessage(error, names);
      // Unknown failures are not the customer's fault: keep the draft so they can press confirm again.
      if (message === GENERIC_FAILURE) await this.drafts.restore(userId, draft);
      return { status: 'failed', message };
    }
  }

  async cancel(userId: number, draftId: string): Promise<{ cancelled: boolean; message: string }> {
    let cancelled = false;
    try {
      cancelled = await this.drafts.discard(userId, draftId);
    } catch {
      /* nothing to cancel */
    }
    return { cancelled, message: cancelled ? 'تمام، لغيت الطلب المقترح. بدك شي تاني؟' : 'ما في طلب معلّق لإلغائه.' };
  }

  private async quote(userId: number, dto: CreateOrderDto, names: ReadonlyMap<number, string>): Promise<OrderSummary> {
    try {
      await this.db.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
        const games = await this.inventory.validateAvailability(userId, dto, transaction);
        const { rows, total } = this.pricing.calculate(dto, games);
        const coupon = dto.coupon_code ? await this.coupons.apply(userId, dto.coupon_code, total, transaction) : null;
        const discount = coupon?.discount ?? 0n;
        throw new DryRunDone({
          order_type: dto.order_type,
          address: dto.address,
          coupon_code: dto.coupon_code ?? null,
          items: rows.map((r) => ({
            game_id: r.game_id,
            name: names.get(r.game_id) ?? String(r.game_id),
            quantity: r.quantity,
            unit_price: r.unit_price,
            line_total: r.subtotal,
            ...(r.rental_duration ? { rental_days: r.rental_duration } : {}),
            ...(r.requested_start_date ? { start_date: r.requested_start_date } : {}),
            ...(r.requested_end_date ? { end_date: r.requested_end_date } : {}),
          })),
          subtotal: decimal(total),
          discount: decimal(discount),
          total: decimal(total - discount),
        });
      });
    } catch (error) {
      if (error instanceof DryRunDone) return error.summary; // rolled back on purpose
      throw error;
    }
    throw new Error('dry run did not finish');
  }

  /** Strict allow-list parsing of what the model sent. Dates are computed here, never by the model. */
  private parse(a: Args): { dto: CreateOrderDto } | { error: string; missing?: string[] } {
    const order_type = enumArg(a.order_type, Object.values(OrderType));
    if (!order_type) return { error: 'لازم أعرف إذا بدك إيجار ولا شراء.', missing: ['order_type'] };

    const rawItems = Array.isArray(a.items) ? a.items : [];
    if (!rawItems.length) return { error: 'شو اللعبة (أو الألعاب) يلي بدك ياها؟', missing: ['items'] };
    if (rawItems.length > MAX_ITEMS) return { error: `أقصى عدد ألعاب بالطلب الواحد ${MAX_ITEMS}. خلّينا نختار أهم الألعاب.` };

    const today = bookingToday();
    const items: CreateOrderDto['items'] = [];
    const seen = new Set<number>();
    const missing: string[] = [];
    for (const raw of rawItems as Args[]) {
      const game_id = intArg(raw?.game_id, 1, 2_147_483_647);
      const quantity = intArg(raw?.quantity ?? 1, 1, MAX_QUANTITY);
      if (!game_id) return { error: 'ما فهمت أي لعبة بدك. احكيلي اسمها وبلاقيها.' };
      if (!quantity) return { error: `الكمية لازم تكون من 1 لـ${MAX_QUANTITY}.` };
      if (seen.has(game_id)) return { error: 'نفس اللعبة انذكرت مرتين. قلي الكمية بدل ما تكررها.' };
      seen.add(game_id);
      if (order_type === OrderType.PURCHASE) {
        items.push({ game_id, quantity });
        continue;
      }
      const start = typeof raw.start_date === 'string' ? raw.start_date.trim() : '';
      const days = intArg(raw.rental_days, 1, MAX_RENTAL_DAYS);
      if (!start) missing.push(`start_date for game ${game_id}`);
      if (!days) missing.push(`rental_days (1-${MAX_RENTAL_DAYS}) for game ${game_id}`);
      if (!start || !days) continue;
      const first = dateDay(start);
      const current = dateDay(today)!;
      if (first === null || first < current || first > current + MAX_ADVANCE_DAYS) {
        return { error: `تاريخ بداية الإيجار لازم يكون من اليوم (${today}) لحد ${MAX_ADVANCE_DAYS} أيام قدام. أي يوم بتحب؟` };
      }
      items.push({
        game_id,
        quantity,
        requested_start_date: start,
        requested_end_date: addDays(start, days),
        rental_duration: days,
      });
    }
    if (missing.length) {
      return { error: 'لسا ناقصني تاريخ بداية الإيجار وعدد الأيام لكل لعبة. أي يوم بتحب نبدأ وكم يوم؟', missing };
    }

    const address = cleanText(a.address, 500);
    if (address.length < 3) return { error: 'وين بدك نوصّلك الطلب؟ اكتبلي العنوان.', missing: ['address'] };

    let coupon_code: string | undefined;
    if (typeof a.coupon_code === 'string' && a.coupon_code.trim()) {
      if (order_type === OrderType.PURCHASE) return { error: 'الكوبون بيشتغل مع الإيجار بس، مو مع الشراء.' };
      coupon_code = a.coupon_code.trim();
      if (!COUPON_PATTERN.test(coupon_code)) return { error: 'كود الكوبون مو مكتوب صح. تأكد منه وابعته مرة تانية.' };
    }
    return { dto: { order_type, address, items, ...(coupon_code ? { coupon_code } : {}) } as CreateOrderDto };
  }

  private log(op: string, error: unknown): void {
    // Class name only: never the raw message, it can contain internals.
    this.logger.warn(`${op} failed: ${(error as Error)?.constructor?.name ?? 'unknown'}`);
  }
}
