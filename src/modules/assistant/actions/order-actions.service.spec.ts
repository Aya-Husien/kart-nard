import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, bookingToday } from '../../orders/booking/booking-date.policy.js';
import { DraftStoreUnavailable } from './draft.store.js';
import { OrderActionsService } from './order-actions.service.js';

const today = bookingToday();
const rental = (over: Record<string, unknown> = {}) => ({
  order_type: 'RENTAL',
  address: 'دمشق، المزة، بناء 12',
  items: [{ game_id: 5, quantity: 1, start_date: addDays(today, 1), rental_days: 3 }],
  ...over,
});

describe('OrderActionsService', () => {
  let db: any, games: any, orders: any, inventory: any, pricing: any, coupons: any, drafts: any;
  let service: OrderActionsService;

  beforeEach(() => {
    // Like Sequelize: a throw inside the callback rolls back and is rethrown.
    db = { transaction: vi.fn(async (_o: unknown, cb: (t: unknown) => unknown) => cb({})) };
    games = { findOne: vi.fn().mockResolvedValue({ id: 5, name: 'Catan' }) };
    orders = { create: vi.fn().mockResolvedValue({ id: 91, status: 'PENDING', total_amount: 6 }) };
    inventory = { validateAvailability: vi.fn().mockResolvedValue(new Map([[5, { id: 5, name: 'Catan' }]])) };
    pricing = {
      calculate: vi.fn().mockReturnValue({
        total: 600n,
        rows: [{ game_id: 5, quantity: 1, unit_price: '2.00', subtotal: '6.00', rental_duration: 3,
          requested_start_date: addDays(today, 1), requested_end_date: addDays(today, 4) }],
      }),
    };
    coupons = { apply: vi.fn() };
    drafts = {
      save: vi.fn().mockResolvedValue({ draft_id: 'd-1' }),
      peek: vi.fn().mockResolvedValue(null),
      replace: vi.fn(),
      take: vi.fn(), restore: vi.fn(), discard: vi.fn(),
    };
    service = new OrderActionsService(db, games, orders, inventory, pricing, coupons, drafts);
  });

  describe('prepare', () => {
    it('quotes inside a transaction, stores a draft and never creates the order', async () => {
      const res = await service.prepare(7, rental());
      expect(res.ok).toBe(true);
      expect(res.pending).toMatchObject({ draft_id: 'd-1', expires_in_seconds: 600 });
      expect(res.summary).toMatchObject({ order_type: 'RENTAL', subtotal: '6.00', discount: '0.00', total: '6.00' });
      expect(res.summary!.items[0]).toMatchObject({ name: 'Catan', rental_days: 3, end_date: addDays(today, 4) });
      expect(orders.create).not.toHaveBeenCalled();
      const saved = drafts.save.mock.calls[0];
      expect(saved[0]).toBe(7);
      // the end date and duration are computed by the server, not taken from the model
      expect(saved[1].items[0]).toEqual({
        game_id: 5, quantity: 1, requested_start_date: addDays(today, 1), requested_end_date: addDays(today, 4), rental_duration: 3,
      });
    });

    it('applies a coupon in the (rolled back) quote and shows the discount', async () => {
      coupons.apply.mockResolvedValue({ id: 1, discount: 100n });
      const res = await service.prepare(7, rental({ coupon_code: 'SAVE10' }));
      expect(coupons.apply).toHaveBeenCalledWith(7, 'SAVE10', 600n, expect.anything());
      expect(res.summary).toMatchObject({ discount: '1.00', total: '5.00', coupon_code: 'SAVE10' });
    });

    it('explains missing stock kindly and stores nothing', async () => {
      inventory.validateAvailability.mockRejectedValue(new ConflictException('Insufficient stock for game 5 during the requested period'));
      const res = await service.prepare(7, rental());
      expect(res.ok).toBe(false);
      expect(res.user_message).toContain('Catan');
      expect(res.user_message).not.toMatch(/Insufficient|ConflictException/);
      expect(drafts.save).not.toHaveBeenCalled();
    });

    it('asks for what is missing instead of guessing', async () => {
      const noAddress = await service.prepare(7, rental({ address: ' ' }));
      expect(noAddress).toMatchObject({ ok: false, missing: ['address'] });
      const noDates = await service.prepare(7, rental({ items: [{ game_id: 5, quantity: 1 }] }));
      expect(noDates.ok).toBe(false);
      expect(noDates.missing?.length).toBe(2);
      const noType = await service.prepare(7, { items: [{ game_id: 5 }], address: 'abc' });
      expect(noType.missing).toEqual(['order_type']);
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it('rejects out-of-window dates, coupons on purchases and bad input with friendly text', async () => {
      const late = await service.prepare(7, rental({ items: [{ game_id: 5, start_date: addDays(today, 30), rental_days: 2 }] }));
      expect(late.user_message).toContain('7 أيام');
      const purchase = await service.prepare(7, { order_type: 'PURCHASE', address: 'abc', coupon_code: 'X1', items: [{ game_id: 5, quantity: 1 }] });
      expect(purchase.user_message).toContain('الإيجار');
      const dup = await service.prepare(7, rental({ items: [{ game_id: 5, start_date: addDays(today, 1), rental_days: 1 }, { game_id: 5, start_date: addDays(today, 1), rental_days: 1 }] }));
      expect(dup.user_message).toContain('مرتين');
      const weird = await service.prepare(7, rental({ coupon_code: "x'; DROP TABLE" }));
      expect(weird.ok).toBe(false);
      const many = await service.prepare(7, rental({ items: Array.from({ length: 8 }, (_, i) => ({ game_id: i + 1, start_date: addDays(today, 1), rental_days: 1 })) }));
      expect(many.user_message).toContain('7');
      expect(drafts.save).not.toHaveBeenCalled();
    });

    it('answers "try again" when Redis is down', async () => {
      drafts.save.mockRejectedValue(new DraftStoreUnavailable());
      expect((await service.prepare(7, rental())).user_message).toBe('حاول بعد قليل 🙏');
    });

    it('asks the customer to finish the pending order first and shows it again', async () => {
      const pending = { draft_id: 'old', order: {}, summary: { total: '9.00' } };
      drafts.peek.mockResolvedValue({ draft: pending, expires_in_seconds: 420 });
      const res = await service.prepare(7, rental());
      expect(res).toMatchObject({
        ok: false,
        has_pending_order: true,
        pending: { draft_id: 'old', expires_in_seconds: 420, summary: { total: '9.00' } },
      });
      expect(res.user_message).toContain('طلب معلّق');
      expect(db.transaction).not.toHaveBeenCalled();
      expect(drafts.save).not.toHaveBeenCalled();
    });

    it('replaces the waiting order when the customer asked to change it', async () => {
      const old = { draft_id: 'old', order: {}, summary: { total: '9.00' } };
      drafts.peek.mockResolvedValue({ draft: old, expires_in_seconds: 420 });
      drafts.replace.mockResolvedValue({ draft_id: 'new' });
      const res = await service.prepare(7, rental({ replace_pending: true }));
      expect(res).toMatchObject({ ok: true, replaced: true, pending: { draft_id: 'new' } });
      expect(drafts.replace).toHaveBeenCalledWith(7, 'old', expect.anything(), expect.anything());
      expect(drafts.save).not.toHaveBeenCalled();
      expect(orders.create).not.toHaveBeenCalled();
    });

    it('still validates the changed order before replacing anything', async () => {
      drafts.peek.mockResolvedValue({ draft: { draft_id: 'old', order: {}, summary: {} }, expires_in_seconds: 420 });
      inventory.validateAvailability.mockRejectedValue(new ConflictException('Insufficient stock for game 5 during the requested period'));
      const res = await service.prepare(7, rental({ replace_pending: true }));
      expect(res.ok).toBe(false);
      expect(res.user_message).toContain('Catan');
      expect(drafts.replace).not.toHaveBeenCalled(); // the old draft stays untouched
    });

    it('does not replace unless replace_pending is exactly true', async () => {
      drafts.peek.mockResolvedValue({ draft: { draft_id: 'old', order: {}, summary: {} }, expires_in_seconds: 420 });
      for (const value of ['true', 1, 'yes', null]) {
        expect(await service.prepare(7, rental({ replace_pending: value }))).toMatchObject({ ok: false, has_pending_order: true });
      }
      expect(drafts.replace).not.toHaveBeenCalled();
    });

    it('falls back to a normal save when the old draft vanished meanwhile (confirmed / expired)', async () => {
      drafts.peek.mockResolvedValue({ draft: { draft_id: 'old', order: {}, summary: {} }, expires_in_seconds: 5 });
      drafts.replace.mockResolvedValue(null);
      drafts.save.mockResolvedValue({ draft_id: 'fresh' });
      const res = await service.prepare(7, rental({ replace_pending: true }));
      expect(res).toMatchObject({ ok: true, pending: { draft_id: 'fresh' } });
      expect(res.replaced).toBeUndefined();
    });

    it('handles two simultaneous requests: the loser is told to finish the winner', async () => {
      drafts.save.mockResolvedValue(null);
      drafts.peek
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ draft: { draft_id: 'winner', order: {}, summary: {} }, expires_in_seconds: 590 });
      const res = await service.prepare(7, rental());
      expect(res).toMatchObject({ ok: false, has_pending_order: true, pending: { draft_id: 'winner' } });
    });

    it('answers "try again" when Redis is down at the first check', async () => {
      drafts.peek.mockRejectedValue(new DraftStoreUnavailable());
      expect((await service.prepare(7, rental())).user_message).toBe('حاول بعد قليل 🙏');
    });

    it('supports purchase orders without dates', async () => {
      pricing.calculate.mockReturnValue({ total: 3000n, rows: [{ game_id: 5, quantity: 1, unit_price: '30.00', subtotal: '30.00', rental_duration: null, requested_start_date: null, requested_end_date: null }] });
      const res = await service.prepare(7, { order_type: 'PURCHASE', address: 'abc', items: [{ game_id: 5, quantity: 1 }] });
      expect(res.ok).toBe(true);
      expect(drafts.save.mock.calls[0][1].items[0]).toEqual({ game_id: 5, quantity: 1 });
    });
  });

  describe('confirm', () => {
    const draft = { draft_id: 'd-1', order: { order_type: 'RENTAL', items: [] }, summary: { items: [{ game_id: 5, name: 'Catan' }] } };

    it('creates the order from the stored draft only, as the session user', async () => {
      drafts.take.mockResolvedValue(draft);
      const res = await service.confirm(7, 'd-1');
      expect(drafts.take).toHaveBeenCalledWith(7, 'd-1');
      expect(orders.create).toHaveBeenCalledWith(7, draft.order);
      expect(res).toMatchObject({ status: 'created', order: { id: 91 } });
      expect(res.message).toContain('91');
    });

    it('says the draft expired when it is gone (or was already used)', async () => {
      drafts.take.mockResolvedValue(null);
      const res = await service.confirm(7, 'd-1');
      expect(res.status).toBe('expired');
      expect(orders.create).not.toHaveBeenCalled();
    });

    it('turns a stock problem at confirm time into a friendly message and does not restore the draft', async () => {
      drafts.take.mockResolvedValue(draft);
      orders.create.mockRejectedValue(new ConflictException('Insufficient stock for game 5 during the requested period'));
      const res = await service.confirm(7, 'd-1');
      expect(res.status).toBe('failed');
      expect(res.message).toContain('Catan');
      expect(drafts.restore).not.toHaveBeenCalled();
    });

    it('hides unexpected failures and keeps the draft so the customer can press confirm again', async () => {
      drafts.take.mockResolvedValue(draft);
      orders.create.mockRejectedValue(new Error('connection to db-prod.internal refused'));
      const res = await service.confirm(7, 'd-1');
      expect(res.status).toBe('failed');
      expect(res.message).not.toMatch(/db-prod|refused/);
      expect(drafts.restore).toHaveBeenCalledWith(7, draft);
    });

    it('answers "try again" when Redis is down', async () => {
      drafts.take.mockRejectedValue(new DraftStoreUnavailable());
      expect((await service.confirm(7, 'd-1')).message).toBe('حاول بعد قليل 🙏');
    });
  });

  it('cancel only reports what happened', async () => {
    drafts.discard.mockResolvedValue(true);
    expect((await service.cancel(7, 'd-1')).cancelled).toBe(true);
    drafts.discard.mockResolvedValue(false);
    expect((await service.cancel(7, 'x')).cancelled).toBe(false);
  });
});
