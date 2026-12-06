import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { QueryTypes, Sequelize } from 'sequelize';

// Black-box HTTP tests against the running Nest app and its REAL PostgreSQL DB.
// Never point this suite at your normal development or production database.
const run = `orders-e2e-${randomUUID()}`;
const DAY = 86_400_000;
const format = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit',
});
function today(): string {
  const parts = format.formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
let anchor: string;
function date(offset: number): string {
  return new Date(Date.parse(`${anchor}T00:00:00Z`) + offset * DAY).toISOString().slice(0, 10);
}
type Item = { game_id: number; quantity: number; requested_start_date?: string; requested_end_date?: string; rental_duration?: number };
type Order = { id: number; status: string; user_id: number; total_amount: number; rental_fee: number; security_deposit_total: number; items_subtotal: number; discount_amount: number; items: { id: number; game_id: number; status: string; rental: unknown; requested_start_date?: string; requested_end_date?: string; rental_duration?: number; subtotal: number; rental_fee: number; security_deposit_total: number; total_amount: number }[] };
type Rental = { id: number; start_date: string | Date; due_date: string | Date; actual_return_date: string | Date | null };
type Counts = { orders: number; items: number; rentals: number };
type Reply = { status: number; body: unknown; cookie: string | null };
type Bind = Record<string, string | number | number[] | null>;
let db: Sequelize | undefined;
let base: string;
let customer: string;
let other: string;
let admin: string;
let adminId: number;
let customerId: number;
const couponIds: number[] = [];
let categoryId: number;
const games: number[] = [];
let serial = 0;

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`Expected object: ${JSON.stringify(value)}`);
  return value as Record<string, unknown>;
}
function data<T>(reply: Reply): T {
  const body = object(reply.body);
  return (body.data ?? body) as T;
}
function status(reply: Reply, expected: number): void {
  expect(reply.status, JSON.stringify(reply.body)).toBe(expected);
}
async function http(method: string, path: string, cookie?: string, body?: unknown): Promise<Reply> {
  const headers: Record<string, string> = { 'X-CSRF-Protection': '1', Accept: 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${base}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* keep non-JSON error for diagnostics */ }
  return { status: response.status, body: parsed, cookie: response.headers.get('set-cookie') };
}
async function select<T extends object>(sql: string, bind: Bind = {}): Promise<T[]> {
  if (!db) throw new Error('Test database not initialized');
  return db.query<T>(sql, { bind, type: QueryTypes.SELECT });
}
async function login(email: string, password: string): Promise<string> {
  const response = await http('POST', '/auth/login', undefined, { email, password });
  // Do not print credentials or cookies in assertions.
  expect([200, 201], `Login failed for ${email}: ${response.status}`).toContain(response.status);
  if (!response.cookie) throw new Error(`No session cookie for ${email}`);
  return response.cookie.split(';')[0]!;
}
async function game(stock: number, active = true): Promise<number> {
  // Columns match the latest games.seeder INSERT observed in the project.
  const [row] = await select<{ id: number }>(`
    INSERT INTO games (name, description, category_id, purchase_price, rental_price_per_day,
      stock_quantity, rented_quantity, status, min_age, level_game, min_players,
      max_players, play_duration_minutes, subscription_tier, created_at, updated_at)
    VALUES ($name, 'Isolated orders integration fixture', $category, 25.00, 2.50,
      $stock, 0, $status, 8, 'EASY', 1, 4, 30, 'A', now(), now()) RETURNING id
  `, { name: `${run}-${++serial}`, category: categoryId, stock, status: active ? 'ACTIVE' : 'INACTIVE' });
  games.push(row!.id);
  return row!.id;
}
function item(id: number, qty: number, start: number, end: number): Item {
  return { game_id: id, quantity: qty, requested_start_date: date(start), requested_end_date: date(end), rental_duration: end - start };
}
function body(items: Item[], type: 'RENTAL' | 'PURCHASE' = 'RENTAL') {
  return { order_type: type, address: `${run} / ${++serial}`, items };
}
function create(items: Item[], cookie = customer) { return http('POST', '/orders', cookie, body(items)); }
async function accepted(items: Item[], cookie = customer): Promise<Order> {
  const reply = await create(items, cookie);
  status(reply, 201);
  const order = data<Order>(reply);
  expect(Number.isInteger(order.id)).toBe(true);
  expect(order.items).toHaveLength(items.length);
  expect(order.status).toBe('PENDING');
  return order;
}
async function counts(): Promise<Counts> {
  const [row] = await select<Counts>(`SELECT
    (SELECT count(*)::int FROM orders WHERE address_snapshot LIKE $marker) AS orders,
    (SELECT count(*)::int FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.address_snapshot LIKE $marker) AS items,
    (SELECT count(*)::int FROM rentals r JOIN order_items i ON i.id=r.order_item_id JOIN orders o ON o.id=i.order_id WHERE o.address_snapshot LIKE $marker) AS rentals`, { marker: `${run}%` });
  return row!;
}
async function rejected(items: Item[], expected = 409): Promise<void> {
  const before = await counts();
  status(await create(items), expected);
  expect(await counts()).toEqual(before); // No partial writes on a rejected request.
}
async function inventory(id: number) {
  const [row] = await select<{ stock_quantity: number; rented_quantity: number }>(`SELECT stock_quantity, rented_quantity FROM games WHERE id=$id`, { id });
  return row!;
}
async function rentals(itemId: number) {
  return select<Rental>('SELECT id, start_date, due_date, actual_return_date FROM rentals WHERE order_item_id=$id', { id: itemId });
}
function change(order: Order, state: string, cookie = admin, itemId = order.items[0]!.id) {
  return http('PATCH', `/admin/orders/${order.id}/items/${itemId}/status`, cookie, { status: state });
}
async function storedState(order: Order) {
  const [row] = await select<{ status: string }>('SELECT status FROM order_items WHERE id=$id', { id: order.items[0]!.id });
  return row!.status;
}
// Simulate historical booking without changing application clock or waiting days.
async function shift(order: Order, start: number, end: number) {
  await select(`UPDATE order_items SET requested_start_date=CAST($start AS date), requested_end_date=CAST($end AS date) WHERE id=$id RETURNING id`, { start: date(start), end: date(end), id: order.items[0]!.id });
  await select(`UPDATE orders SET created_at=(CAST($created AS date)::timestamp AT TIME ZONE 'Asia/Damascus') WHERE id=$id RETURNING id`, { created: date(start - 1), id: order.id });
}
async function inspectReturn(order: Order, good: number, damaged: number) {
  const [r] = await rentals(order.items[0]!.id);
  await select(`UPDATE rentals SET actual_return_date=GREATEST(now(),start_date) WHERE id=$id RETURNING id`, { id: r!.id });
  await select(`INSERT INTO return_inspections (rental_id, condition, notes, good_quantity, damaged_quantity, inspected_by, created_at)
    VALUES ($id, $condition, $notes, $good, $damaged, $admin, now()) RETURNING id`,
    { id: r!.id, condition: damaged ? 'DAMAGED' : 'GOOD', notes: `${run} test inspection`, good, damaged, admin: adminId });
}

beforeAll(async () => {
  if (process.env.ORDERS_TEST_CONFIRM !== 'YES' || process.env.NODE_ENV === 'production') throw new Error('Set ORDERS_TEST_CONFIRM=YES for the dedicated local test database only.');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL required');
  const parsed = new URL(url);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) || !decodeURIComponent(parsed.pathname).endsWith('_test')) throw new Error('Use a local PostgreSQL database ending in _test.');
  const api = new URL(process.env.ORDERS_TEST_API_URL ?? 'http://localhost:3001/api/v1');
  if (api.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(api.hostname)) throw new Error('Use a local HTTP test server.');
  base = api.href.replace(/\/$/, '');
  anchor = today();
  db = new Sequelize(url, { dialect: 'postgres', logging: false });
  await db.authenticate();
  const [category] = await select<{ id: number }>('SELECT id FROM categories ORDER BY id LIMIT 1');
  if (!category) throw new Error('Run seed:roles, seed:categories and seed:customers first.');
  categoryId = category.id;
  const email = process.env.ORDERS_TEST_CUSTOMER_EMAIL ?? 'ahmad.khalil@example.com';
  const otherEmail = process.env.ORDERS_TEST_OTHER_EMAIL ?? 'sara.hassan@example.com';
  const adminEmail = process.env.ORDERS_TEST_ADMIN_EMAIL ?? 'ad-a@gmail.com';
  const pass = process.env.SEED_CUSTOMER_PASSWORD;
  const adminPass = process.env.ORDERS_TEST_ADMIN_PASSWORD;
  if (!pass || !adminPass) throw new Error('Set SEED_CUSTOMER_PASSWORD and ORDERS_TEST_ADMIN_PASSWORD.');
  const users = await select<{ id: number; email: string; role: string }>(`SELECT u.id,u.email,r.name AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.email IN ($email,$other,$admin) AND u.status='ACTIVE'`, { email, other: otherEmail, admin: adminEmail });
  customerId = users.find((u) => u.email === email && u.role === 'CUSTOMER')?.id ?? 0;
  adminId = users.find((u) => u.email === adminEmail && u.role === 'ADMIN')?.id ?? 0;
  if (!customerId || !adminId || email === otherEmail || !users.some((u) => u.email === otherEmail && u.role === 'CUSTOMER')) throw new Error('Seed two different customers and one admin first.');
  customer = await login(email, pass);
  other = await login(otherEmail, pass);
  admin = await login(adminEmail, adminPass);
  // Sanity-check the API and its DB. The documented setup requires the same
  // dedicated database in both processes; a zero-stock fixture should return 409.
  const probe = await game(0);
  const response = await create([item(probe, 1, 0, 1)]);
  status(response, 409);
  expect(await counts()).toEqual({ orders: 0, items: 0, rentals: 0 });
  const positive = await accepted([item(await game(1), 1, 0, 1)]);
  const [stored] = await select<{ id: number }>('SELECT id FROM orders WHERE id=$id AND address_snapshot LIKE $marker', { id: positive.id, marker: `${run}%` });
  if (!stored) throw new Error('API and test SQL do not use the same database. Check DATABASE_URL in both terminals.');
}, 60_000);

afterAll(async () => {
  if (!db) return;
  try {
    // Only remove this run's fixtures. Never TRUNCATE, delete seed accounts, or reset IDs.
    await db.transaction(async (transaction) => {
      const bind = { marker: `${run}%`, ids: games };
      const itemIds = `SELECT i.id FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.address_snapshot LIKE $marker`;
      const rentalIds = `SELECT id FROM rentals WHERE order_item_id IN (${itemIds})`;
      for (const sql of [
        `DELETE FROM return_inspections WHERE rental_id IN (${rentalIds})`,
        `DELETE FROM rental_extensions WHERE rental_id IN (${rentalIds})`,
        `DELETE FROM rentals WHERE order_item_id IN (${itemIds})`,
        `DELETE FROM order_items WHERE id IN (${itemIds})`,
        'DELETE FROM orders WHERE address_snapshot LIKE $marker',
        'DELETE FROM user_coupons WHERE coupon_id=ANY($couponIds::int[])',
        'DELETE FROM coupons WHERE id=ANY($couponIds::int[]) AND name LIKE $marker',
        'DELETE FROM games WHERE id=ANY($ids::int[]) AND name LIKE $marker',
      ]) await db!.query(sql, { bind: sql.includes('$ids') ? bind : sql.includes('$couponIds') ? { couponIds, ...(sql.includes('$marker') ? { marker: bind.marker } : {}) } : { marker: bind.marker }, transaction });
    });
  } finally { await db.close(); }
}, 60_000);

// The test cases use independent fixtures and run sequentially; only the explicit
// race tests make simultaneous HTTP calls. All intervals are [start,end).
describe('Orders | time-based availability', () => {
  it('one copy: two separate future periods both succeed', async () => {
    const g = await game(1);
    await accepted([item(g, 1, 1, 3)]);
    await accepted([item(g, 1, 6, 9)], other);
    expect(await inventory(g)).toEqual({ stock_quantity: 1, rented_quantity: 0 });
  });
  it('one copy: later reservation does not block an earlier non-overlapping order', async () => {
    const g = await game(1);
    await accepted([item(g, 1, 6, 9)]);
    await accepted([item(g, 1, 1, 4)], other);
  });
  it('return day is exclusive: adjacent reservations succeed', async () => {
    const g = await game(1);
    await accepted([item(g, 1, 1, 4)]);
    await accepted([item(g, 1, 4, 7)], other);
  });
  it.each([
    ['same interval', 2, 5], ['partial overlap from left', 0, 3],
    ['partial overlap from right', 4, 7], ['contained interval', 3, 4], ['enclosing interval', 1, 6],
  ] as const)('one copy: rejects %s', async (_name, start, end) => {
    const g = await game(1);
    await accepted([item(g, 1, 2, 5)]);
    await rejected([item(g, 1, start, end)]);
  });
  it('overlapping dates with enough stock: exact capacity accepted', async () => {
    const g = await game(5);
    await accepted([item(g, 3, 1, 6)]);
    await accepted([item(g, 2, 2, 5)], other);
  });
  it('overlapping dates with insufficient remaining stock: rejected', async () => {
    const g = await game(5);
    await accepted([item(g, 3, 1, 6)]);
    await rejected([item(g, 3, 2, 5)]);
  });
  it('zero overlap but requested quantity exceeds TOTAL stock: rejected', async () => {
    const g = await game(2);
    await accepted([item(g, 2, 1, 3)]);
    await rejected([item(g, 3, 5, 7)]);
  });
  it('all stock reserved in another period: full quantity still accepted', async () => {
    const g = await game(2);
    await accepted([item(g, 2, 1, 3)]);
    await accepted([item(g, 2, 5, 8)], other);
  });
  it('peak, not sum: two non-concurrent 3-copy bookings and a 2-copy request fit stock 5', async () => {
    const g = await game(5);
    await accepted([item(g, 3, 1, 3)]);
    await accepted([item(g, 3, 4, 6)]);
    await accepted([item(g, 2, 2, 5)], other);
  });
  it('same summed bookings but true simultaneous peak exceeds capacity', async () => {
    const g = await game(5);
    await accepted([item(g, 3, 1, 4)]);
    await accepted([item(g, 2, 3, 6)]);
    await rejected([item(g, 1, 2, 5)]);
  });
  it('end and start events on same day must not double-count stock', async () => {
    const g = await game(5);
    await accepted([item(g, 3, 1, 4)]);
    await accepted([item(g, 3, 4, 7)]);
    await accepted([item(g, 2, 2, 6)], other);
  });
  it('zero stock: reject even with an empty booking calendar', async () => {
    await rejected([item(await game(0), 1, 1, 3)]);
  });
  it('different games and independent periods in one order; correct total and stored dates', async () => {
    const a = await game(3), b = await game(2);
    const order = await accepted([item(a, 2, 1, 4), item(b, 1, 4, 8)]);
    expect(order.total_amount).toBe(31.25); // rental fee 25 + deposit 6.25
    const rows = await select<{ game_id: number; start: string; end: string; rental_duration: number; period_ok: boolean }>(`SELECT game_id, requested_start_date::text AS start, requested_end_date::text AS end, rental_duration,
      requested_period=daterange(requested_start_date,requested_end_date,'[)') AS period_ok FROM order_items WHERE order_id=$id ORDER BY game_id`, { id: order.id });
    expect(rows).toEqual([
      { game_id: a, start: date(1), end: date(4), rental_duration: 3, period_ok: true },
      { game_id: b, start: date(4), end: date(8), rental_duration: 4, period_ok: true },
    ]);
    expect(await inventory(a)).toEqual({ stock_quantity: 3, rented_quantity: 0 });
  });
  it('atomic multi-item rejection: one unavailable item means no order and no reservation', async () => {
    const a = await game(1), b = await game(1);
    await accepted([item(b, 1, 2, 5)]);
    await rejected([item(a, 1, 2, 5), item(b, 1, 2, 5)]);
    await accepted([item(a, 1, 2, 5)]); // proves first item was not left reserved
  });
  it('concurrent customers compete for last copy: exactly one 201, one 409', async () => {
    const g = await game(1);
    const before = await counts();
    const replies = await Promise.all([create([item(g, 1, 1, 5)]), create([item(g, 1, 1, 5)], other)]);
    expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await counts()).toEqual({ ...before, orders: before.orders + 1, items: before.items + 1 });
  });
  it('concurrent customers for separate periods: both succeed', async () => {
    const g = await game(1);
    const replies = await Promise.all([create([item(g, 1, 1, 3)]), create([item(g, 1, 4, 6)], other)]);
    for (const reply of replies) status(reply, 201);
  });
  it('opposite order of multi-game locks: no deadlock, one winner', async () => {
    const a = await game(1), b = await game(1);
    const replies = await Promise.all([
      create([item(a, 1, 1, 5), item(b, 1, 1, 5)]),
      create([item(b, 1, 1, 5), item(a, 1, 1, 5)], other),
    ]);
    expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
  });
});

describe('Orders | validation and access', () => {
  it.each([[0, 1], [7, 8], [7, 37]])('accepts boundary start +%i, end +%i', async (start, end) => {
    await accepted([item(await game(1), 1, start!, end!)]);
  });
  it.each([[-1, 2], [8, 10], [0, 0], [2, 1], [0, 31]])('rejects invalid window +%i to +%i', async (start, end) => {
    await rejected([item(await game(1), 1, start!, end!)], 400);
  });
  it('rejects duration inconsistent with dates', async () => {
    await rejected([{ ...item(await game(1), 1, 1, 4), rental_duration: 2 }], 400);
  });
  it('rejects missing rental dates', async () => {
    await rejected([{ game_id: await game(1), quantity: 1 }], 400);
  });
  it('rejects impossible calendar date', async () => {
    await rejected([{ ...item(await game(1), 1, 1, 4), requested_start_date: '2026-02-30' }], 400);
  });
  it.each([0, -1, 1.5])('rejects invalid quantity %s', async (qty) => {
    await rejected([item(await game(2), qty, 1, 4)], 400);
  });
  it('rejects duplicate game IDs even if dates do not overlap (current rule)', async () => {
    const g = await game(2);
    await rejected([item(g, 1, 1, 3), item(g, 1, 4, 6)], 400);
  });
  it('rejects empty orders', async () => {
    await rejected([], 400);
  });

  it('accepts orders with eight different games', async () => {
    const items: Item[] = [];

    for (let i = 0; i < 8; i++) {
      items.push(item(await game(1), 1, 1, 3));
    }

    await accepted(items);
  });
  it('rejects inactive game', async () => { await rejected([item(await game(2, false), 1, 1, 4)]); });
  it('unknown game returns 404', async () => {
    const [row] = await select<{ id: number }>('SELECT 2147483647 AS id WHERE NOT EXISTS (SELECT 1 FROM games WHERE id=2147483647)');
    if (!row) throw new Error('Missing-ID fixture collision');
    await rejected([item(row.id, 1, 1, 3)], 404);
  });
  it('purchase without completed rental is forbidden', async () => {
    const g = await game(1);
    status(await http('POST', '/orders', customer, body([{ game_id: g, quantity: 1 }], 'PURCHASE')), 403);
  });
  it('purchase with rental dates is invalid', async () => {
    status(await http('POST', '/orders', customer, body([item(await game(1), 1, 1, 3)], 'PURCHASE')), 400);
  });
  it('customer can list/read own orders, another customer cannot read them', async () => {
    const order = await accepted([item(await game(1), 1, 1, 3)]);
    const detail = await http('GET', `/orders/${order.id}`, customer);
    status(detail, 200); expect(data<Order>(detail).id).toBe(order.id);
    status(await http('GET', `/orders/${order.id}`, other), 404);
    const list = await http('GET', '/orders?page=1&limit=100&order_type=RENTAL&status=PENDING', customer);
    status(list, 200);
    expect(data<{ items: Order[] }>(list).items.some((o) => o.id === order.id)).toBe(true);
    const adminList = await http('GET', '/admin/orders?page=1&limit=100', admin);
    status(adminList, 200);
    expect(data<{ items: Order[] }>(adminList).items.some((o) => o.id === order.id && o.user_id === customerId)).toBe(true);
    status(await http('GET', `/admin/orders/${order.id}`, admin), 200);
    status(await http('GET', '/admin/orders', customer), 403);
    status(await change(order, 'PREPARING', customer), 403);
    status(await http('GET', '/orders'), 401);
    status(await http('POST', '/orders', admin, body([item(order.items[0]!.game_id, 1, 5, 6)])), 403);
  });
  it('invalid pagination and unknown status are rejected', async () => {
    status(await http('GET', '/orders?page=0&limit=101', customer), 400);
    const order = await accepted([item(await game(1), 1, 1, 3)]);
    status(await change(order, 'INVALID'), 400);
    expect(await storedState(order)).toBe('PENDING');
  });
});

describe('Orders | lifecycle and physical stock', () => {
  it('status can skip to PREPARING; dates remain empty until receipt', async () => {
    const g = await game(1);
    const o = await accepted([item(g, 1, 0, 3)]);
    status(await change(o, 'PREPARING'), 200);
    expect(await storedState(o)).toBe('PREPARING');
    status(await change(o, 'DELIVERING'), 200);
    expect(await rentals(o.items[0]!.id)).toHaveLength(0);
    expect(await inventory(g)).toEqual({ stock_quantity: 1, rented_quantity: 0 });
    status(await change(o, 'DELIVERED'), 200);
    const [r] = await rentals(o.items[0]!.id);
    expect(new Date(r!.due_date).getTime() - new Date(r!.start_date).getTime()).toBe(3 * DAY);
    expect(r!.actual_return_date).toBeNull();
    expect(await inventory(g)).toEqual({ stock_quantity: 1, rented_quantity: 1 });
    status(await change(o, 'DELIVERED'), 200); // idempotent
    expect(await rentals(o.items[0]!.id)).toHaveLength(1);
    expect(await inventory(g)).toEqual({ stock_quantity: 1, rented_quantity: 1 });
    status(await change(o, 'PENDING'), 409);
    status(await change(o, 'COMPLETED'), 409);
    expect(await storedState(o)).toBe('DELIVERED');
  });
  it('delayed receipt preserves requested dates but recalculates actual due date', async () => {
    const o = await accepted([item(await game(1), 1, 0, 3)]);
    await shift(o, -2, 1);
    const before = Date.now();
    status(await change(o, 'DELIVERED'), 200);
    const [r] = await rentals(o.items[0]!.id);
    expect(new Date(r!.start_date).getTime()).toBeGreaterThanOrEqual(before - 5000);
    expect(new Date(r!.start_date).getTime()).toBeLessThanOrEqual(Date.now() + 5000);
    expect(new Date(r!.due_date).getTime() - new Date(r!.start_date).getTime()).toBe(3 * DAY);
    const reply = await http('GET', `/orders/${o.id}`, customer);
    status(reply, 200);
    expect(data<Order>(reply).items[0]).toMatchObject({ requested_start_date: date(-2), requested_end_date: date(1), rental_duration: 3 });
  });
  it('delayed delivery would overlap next reservation: reject without stock mutation', async () => {
    const g = await game(1);
    const first = await accepted([item(g, 1, 0, 3)]);
    const next = await accepted([item(g, 1, 3, 5)], other);
    await shift(first, -2, 1); await shift(next, 1, 3);
    status(await change(first, 'DELIVERED'), 409);
    expect(await rentals(first.items[0]!.id)).toHaveLength(0);
    expect(await storedState(first)).toBe('PENDING');
    expect(await inventory(g)).toEqual({ stock_quantity: 1, rented_quantity: 0 });
  });
  it('physically rented today but forecast to return before future booking: accept reservation', async () => {
    const g = await game(1);
    const o = await accepted([item(g, 1, 0, 3)]);
    status(await change(o, 'DELIVERED'), 200);
    await accepted([item(g, 1, 4, 7)], other);
    expect(await inventory(g)).toEqual({ stock_quantity: 1, rented_quantity: 1 });
  });
  it('overdue unreturned copy: future booking is rejected', async () => {
    const g = await game(1);
    const o = await accepted([item(g, 1, 0, 3)]);
    status(await change(o, 'DELIVERED'), 200);
    await shift(o, -4, -1);
    await select(`UPDATE rentals SET start_date=(CAST($start AS date)::timestamp AT TIME ZONE 'Asia/Damascus'), due_date=(CAST($due AS date)::timestamp AT TIME ZONE 'Asia/Damascus') WHERE order_item_id=$id RETURNING id`, { start: date(-4), due: date(-1), id: o.items[0]!.id });
    await rejected([item(g, 1, 5, 8)]);
  });
  it('returned but not inspected: cannot complete or reuse the stock', async () => {
    const g = await game(1);
    const o = await accepted([item(g, 1, 0, 3)]);
    status(await change(o, 'DELIVERED'), 200);
    await select(`UPDATE rentals SET actual_return_date=GREATEST(now(),start_date) WHERE order_item_id=$id RETURNING id`, { id: o.items[0]!.id });
    status(await change(o, 'COMPLETED'), 409);
    await rejected([item(g, 1, 5, 8)]);
    expect(await inventory(g)).toEqual({ stock_quantity: 1, rented_quantity: 1 });
  });
  it('successful inspection releases stock; completed rental enables purchase', async () => {
    const g = await game(1);
    const o = await accepted([item(g, 1, 0, 3)]);
    status(await change(o, 'DELIVERED'), 200);
    await inspectReturn(o, 1, 0);
    status(await change(o, 'COMPLETED'), 200);
    expect(await inventory(g)).toEqual({ stock_quantity: 1, rented_quantity: 0 });
    const reserved = await accepted([item(g, 1, 4, 7)], other);
    // Purchase consumes one copy permanently: it cannot steal a future reservation.
    status(await http('POST', '/orders', customer, body([{ game_id: g, quantity: 1 }], 'PURCHASE')), 409);
    expect(await storedState(reserved)).toBe('PENDING');
    // Another game with a completed rental and no future reservations can be purchased.
    const b = await game(1);
    const prior = await accepted([item(b, 1, 0, 2)]);
    status(await change(prior, 'DELIVERED'), 200);
    await inspectReturn(prior, 1, 0);
    status(await change(prior, 'COMPLETED'), 200);
    const reply = await http('POST', '/orders', customer, body([{ game_id: b, quantity: 1 }], 'PURCHASE'));
    status(reply, 201);
    const purchase = data<Order>(reply);
    expect(purchase).toMatchObject({ total_amount: 25, rental_fee: 0, security_deposit_total: 0 });
    expect(purchase.items[0]).toMatchObject({ rental_fee: 0, security_deposit_total: 0, total_amount: 25 });
    status(await change(purchase, 'DELIVERED'), 200);
    expect(await inventory(b)).toEqual({ stock_quantity: 0, rented_quantity: 0 });
    expect(await rentals(purchase.items[0]!.id)).toHaveLength(0);
  });
  it('damaged return reduces total stock and frees only usable inventory', async () => {
    const g = await game(2);
    const o = await accepted([item(g, 2, 0, 3)]);
    status(await change(o, 'DELIVERED'), 200);
    await inspectReturn(o, 1, 1);
    status(await change(o, 'COMPLETED'), 200);
    expect(await inventory(g)).toEqual({ stock_quantity: 1, rented_quantity: 0 });
    await rejected([item(g, 2, 4, 6)]);
    await accepted([item(g, 1, 4, 6)]);
  });
  it('parent status follows slowest item', async () => {
    const o = await accepted([item(await game(1), 1, 0, 3), item(await game(1), 1, 0, 3)]);
    status(await change(o, 'PREPARING'), 200);
    let reply = await http('GET', `/admin/orders/${o.id}`, admin);
    status(reply, 200); expect(data<Order>(reply).status).toBe('PENDING');
    status(await change(o, 'PREPARING', admin, o.items[1]!.id), 200);
    reply = await http('GET', `/admin/orders/${o.id}`, admin);
    status(reply, 200); expect(data<Order>(reply).status).toBe('PROCESSING');
  });
});

describe('Orders | rental fee and security deposit', () => {
  it('quotes multiple games without writing; create and details persist the same price snapshots', async () => {
    const a = await game(3), b = await game(2);
    const items = [item(a, 2, 1, 4), item(b, 1, 4, 8)];
    const payload = body(items);
    const before = await counts();
    const quoteReply = await http('POST', '/orders/quote', customer, payload);
    status(quoteReply, 200);
    const quote = data<Order>(quoteReply);
    const expected = { items_subtotal: 25, rental_fee: 25, security_deposit_total: 6.25, discount_amount: 0, total_amount: 31.25 };
    expect(quote).toMatchObject(expected);
    expect(quote.items).toMatchObject([
      { game_id: a, rental_fee: 15, security_deposit_total: 3.75, total_amount: 18.75 },
      { game_id: b, rental_fee: 10, security_deposit_total: 2.5, total_amount: 12.5 },
    ]);
    expect(await counts()).toEqual(before);
    const reply = await http('POST', '/orders', customer, { ...payload, expected_total_amount: quote.total_amount });
    status(reply, 201);
    const order = data<Order>(reply);
    expect(order).toMatchObject(expected);
    expect(order.items).toMatchObject(quote.items.map(row => ({ game_id: row.game_id, rental_fee: row.rental_fee, security_deposit_total: row.security_deposit_total, total_amount: row.total_amount })));
    const [stored] = await select<{ rental_fee: string; security_deposit_total: string; total_amount: string }>('SELECT rental_fee,security_deposit_total,total_amount FROM orders WHERE id=$id', { id: order.id });
    expect(stored).toEqual({ rental_fee: '25.00', security_deposit_total: '6.25', total_amount: '31.25' });
    const persisted = await select<{ rental_fee: string; security_deposit_total: string; total_amount: string }>('SELECT rental_fee,security_deposit_total,total_amount FROM order_items WHERE order_id=$id ORDER BY game_id', { id: order.id });
    expect(persisted).toEqual([{ rental_fee: '15.00', security_deposit_total: '3.75', total_amount: '18.75' }, { rental_fee: '10.00', security_deposit_total: '2.50', total_amount: '12.50' }]);
    await select('UPDATE games SET rental_price_per_day=99.00 WHERE id IN ($a,$b) RETURNING id', { a, b });
    const detail = await http('GET', `/orders/${order.id}`, customer);
    status(detail, 200);
    expect(data<Order>(detail)).toMatchObject(expected);
    expect(data<Order>(detail).items).toMatchObject(order.items);
  });
  it('rejects unauthenticated and admin quotes; quotes without address do not reserve stock', async () => {
    const g = await game(1);
    const payload = { order_type: 'RENTAL', items: [item(g, 1, 1, 3)] };
    status(await http('POST', '/orders/quote', undefined, payload), 401);
    status(await http('POST', '/orders/quote', admin, payload), 403);
    status(await http('POST', '/orders/quote', customer, payload), 200);
    status(await http('POST', '/orders/quote', other, payload), 200);
    await accepted(payload.items, other);
    status(await http('POST', '/orders/quote', customer, payload), 409);
  });
  it('rejects an outdated quote without writing an order', async () => {
    const g = await game(1);
    const payload = body([item(g, 1, 1, 3)]);
    const quote = await http('POST', '/orders/quote', customer, payload);
    status(quote, 200);
    await select('UPDATE games SET rental_price_per_day=10 WHERE id=$id RETURNING id', { id: g });
    const before = await counts();
    status(await http('POST', '/orders', customer, { ...payload, expected_total_amount: data<Order>(quote).total_amount }), 409);
    expect(await counts()).toEqual(before);
  });
  it('statistics count the earned rental fee, not the refundable deposit', async () => {
    const g = await game(1);
    const order = await accepted([item(g, 1, 0, 2)]);
    expect(order.total_amount).toBe(6.25);
    const revenue = async () => {
      const reply = await http('GET', '/admin/statistics/overview?period=all', admin);
      status(reply, 200);
      return Number(data<{ data: { overview: { rental_amount: string } } }>(reply).data.overview.rental_amount);
    };
    const before = await revenue();
    status(await change(order, 'DELIVERED'), 200);
    expect(await revenue() - before).toBe(5);
  });
  it('rejects client-supplied price fields and invalid security deposits at DB level', async () => {
    const g = await game(1);
    status(await http('POST', '/orders/quote', customer, { ...body([item(g, 1, 1, 3)]), security_deposit_total: 0 }), 400);
    const order = await accepted([item(g, 1, 1, 3)]);
    await expect(select('UPDATE order_items SET security_deposit_total=-1 WHERE id=$id RETURNING id', { id: order.items[0]!.id })).rejects.toThrow();
    await expect(select('UPDATE order_items SET security_deposit_total=2 WHERE id=$id RETURNING id', { id: order.items[0]!.id })).rejects.toThrow();
  });
});

describe('Orders | coupons and database constraints', () => {
  async function coupon(minimum = 0, expired = false): Promise<string> {
    const code = `${run}-${++serial}`;
    const [definition] = await select<{ id: number }>(`INSERT INTO coupons (name,discount_type,discount_value,min_order_amount,applicable_to,usage_limit,valid_from,valid_until,status)
      VALUES ($name,'FIXED',2.00,$minimum,'RENTAL',5,now()-interval '10 days',now()+interval '10 days','ACTIVE') RETURNING id`, { name: code, minimum });
    couponIds.push(definition!.id);
    await select(`INSERT INTO user_coupons (user_id,coupon_id,code,is_used,expires_at)
      VALUES ($user,$id,$code,false,now()+(CAST($days AS integer) * interval '1 day')) RETURNING id`, { user: customerId, id: definition!.id, code, days: expired ? -1 : 1 });
    return code;
  }
  async function used(code: string): Promise<boolean> {
    const [row] = await select<{ is_used: boolean }>('SELECT is_used FROM user_coupons WHERE code=$code', { code });
    return row!.is_used;
  }
  function withCoupon(items: Item[], code: string, cookie = customer) {
    return http('POST', '/orders', cookie, { ...body(items), coupon_code: code });
  }
  it('quote does not redeem coupon; coupon discounts rental fee only and stale quote rolls back redemption', async () => {
    const g = await game(2); const code = await coupon();
    const payload = { ...body([item(g, 1, 1, 5)]), coupon_code: code };
    const quote = await http('POST', '/orders/quote', customer, payload);
    status(quote, 200);
    expect(data<Order>(quote)).toMatchObject({ rental_fee: 10, security_deposit_total: 2.5, discount_amount: 2, total_amount: 10.5 });
    expect(await used(code)).toBe(false);
    const before = await counts();
    status(await http('POST', '/orders', customer, { ...payload, expected_total_amount: 10 }), 409);
    expect(await used(code)).toBe(false);
    expect(await counts()).toEqual(before);
    const result = await http('POST', '/orders', customer, { ...payload, expected_total_amount: 10.5 });
    status(result, 201);
    expect(data<Order>(result)).toMatchObject({ rental_fee: 10, security_deposit_total: 2.5, discount_amount: 2, total_amount: 10.5 });
    expect(await used(code)).toBe(true);
  });
  it('deposit does not satisfy minimum coupon spend', async () => {
    const g = await game(1); const code = await coupon(6);
    const payload = { ...body([item(g, 1, 1, 3)]), coupon_code: code };
    status(await http('POST', '/orders/quote', customer, payload), 400);
    status(await http('POST', '/orders', customer, payload), 400);
    expect(await used(code)).toBe(false);
  });
  it('valid coupon discounts order once; cannot be reused or used by another customer', async () => {
    const g = await game(4); const code = await coupon();
    const reply = await withCoupon([item(g, 1, 1, 5)], code);
    status(reply, 201); expect(data<Order>(reply).total_amount).toBe(10.5);
    expect(await used(code)).toBe(true);
    const before = await counts();
    status(await withCoupon([item(g, 1, 1, 5)], code), 409);
    status(await withCoupon([item(g, 1, 1, 5)], code, other), 404);
    expect(await counts()).toEqual(before);
  });
  it('unavailable game does not consume valid coupon', async () => {
    const g = await game(1); const code = await coupon();
    await accepted([item(g, 1, 1, 5)]);
    const before = await counts();
    status(await withCoupon([item(g, 1, 1, 5)], code), 409);
    expect(await used(code)).toBe(false);
    expect(await counts()).toEqual(before);
    status(await withCoupon([item(g, 1, 5, 7)], code), 201);
  });
  it('expired coupon and unmet minimum do not create orders', async () => {
    const g = await game(2); const expired = await coupon(0, true); const minimum = await coupon(100);
    const before = await counts();
    status(await withCoupon([item(g, 1, 1, 3)], expired), 409);
    status(await withCoupon([item(g, 1, 1, 3)], minimum), 400);
    expect(await used(expired)).toBe(false); expect(await used(minimum)).toBe(false);
    expect(await counts()).toEqual(before);
  });
  it('database CHECK and duration trigger reject direct invalid writes', async () => {
    const o = await accepted([item(await game(1), 1, 0, 3)]);
    const id = o.items[0]!.id;
    await expect(select('UPDATE order_items SET rental_duration=4 WHERE id=$id RETURNING id', { id })).rejects.toMatchObject({ parent: { code: '23514' } });
    await expect(select('UPDATE order_items SET rental_duration=31,requested_end_date=requested_start_date+31 WHERE id=$id RETURNING id', { id })).rejects.toMatchObject({ parent: { code: '23514' } });
    const [row] = await select<{ rental_duration: number }>('SELECT rental_duration FROM order_items WHERE id=$id', { id });
    expect(row!.rental_duration).toBe(3);
  });
});
