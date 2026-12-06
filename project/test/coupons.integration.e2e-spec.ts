import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { QueryTypes, Sequelize } from 'sequelize';
import { setTimeout as sleep } from 'node:timers/promises';

// Real HTTP + real PostgreSQL + the registered NestJS cron. Never call issueRewards manually.
type Bind = Record<string, string | number | number[] | null>;
type Reply = { status: number; body: unknown; cookie: string | null };
type PriceBreakdown = { rental_fee: number; security_deposit_total: number; total_amount: number; discount_amount: number };
type ItemPrice = Omit<PriceBreakdown, 'discount_amount'> & { subtotal: number };
type Quote = PriceBreakdown & { items: ItemPrice[] };
type Order = PriceBreakdown & { id: number; status: string; user_coupon_id: number | null; items: (ItemPrice & { id: number })[] };
type Reward = { id: number; coupon_id: number; user_id: number; code: string; status: string; discount_type: string; discount_value: string; applicable_to: string; is_loyalty: boolean; expires_at: string };
type Page = { items: Reward[]; next_cursor: number | null };
type Credit = { id: number; loyalty_user_coupon_id: number | null };
let db: Sequelize;
let base: string;
let customer: string, other: string, admin: string;
let customerId: number, otherId: number, adminId: number, categoryId: number;
let source: Order, sourceGame: number;
let serial = 0;
const marker = `coupon-e2e-${Date.now()}`;
const DAY = 86_400_000;

function date(offset = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type: string) => parts.find(p => p.type === type)!.value;
  return new Date(Date.parse(`${part('year')}-${part('month')}-${part('day')}T00:00:00Z`) + offset * DAY).toISOString().slice(0, 10);
}
async function sql<T extends object>(statement: string, bind: Bind = {}): Promise<T[]> {
  return db.query<T>(statement, { type: QueryTypes.SELECT, bind });
}
async function http(method: string, path: string, cookie?: string, body?: unknown): Promise<Reply> {
  const headers: Record<string, string> = { Accept: 'application/json', 'X-CSRF-Protection': '1' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15_000) });
  const raw = await res.text();
  let parsed: unknown = raw;
  try { parsed = JSON.parse(raw); } catch { /* preserve non-JSON diagnostics */ }
  return { status: res.status, body: parsed, cookie: res.headers.get('set-cookie') };
}
function status(res: Reply, expected: number) {
  expect(res.status, JSON.stringify(res.body)).toBe(expected);
}
function data<T>(res: Reply): T {
  const body = res.body as { data?: T };
  return (body?.data ?? body) as T;
}
async function login(email: string, password: string) {
  const res = await http('POST', '/auth/login', undefined, { email, password });
  expect([200, 201], `Login status for ${email}`).toContain(res.status);
  if (!res.cookie) throw new Error('Missing session cookie');
  return res.cookie.split(';')[0]!;
}
async function game(stock = 20) {
  const [g] = await sql<{ id: number }>(`INSERT INTO games (name, description, category_id, purchase_price,
    rental_price_per_day, stock_quantity, rented_quantity, status, min_age, level_game, min_players,
    max_players, play_duration_minutes, subscription_tier, created_at, updated_at)
    VALUES ($name, 'Coupon E2E fixture', $category, 25.00, 2.50, $stock, 0, 'ACTIVE', 8, 'EASY', 1, 4, 30, 'A', now(), now()) RETURNING id`,
    { name: `${marker}-${++serial}`, category: categoryId, stock });
  return g!.id;
}
function rentalItem(id: number, quantity = 1, duration = 4) {
  return { game_id: id, quantity, rental_duration: duration, requested_start_date: date(), requested_end_date: date(duration) };
}
function rentalPayload(id: number, code?: string, quantity = 1, duration = 4) {
  return { order_type: 'RENTAL', address: `${marker} / delivery`,
    items: [rentalItem(id, quantity, duration)], ...(code === undefined ? {} : { coupon_code: code }) };
}
function rental(id: number, code?: string, cookie = customer, quantity = 1, duration = 4) {
  return http('POST', '/orders', cookie, rentalPayload(id, code, quantity, duration));
}
async function change(order: Order, state: string) {
  const res = await http('PATCH', `/admin/orders/${order.id}/items/${order.items[0]!.id}/status`, admin, { status: state });
  status(res, 200);
}
async function completeRental(order: Order) {
  await change(order, 'DELIVERED');
  const res = await http('POST', `/admin/orders/${order.id}/items/${order.items[0]!.id}/return-inspection`, admin,
    { condition: 'GOOD', good_quantity: 1, damaged_quantity: 0 });
  status(res, 201);
  const [stored] = await sql<{ status: string }>('SELECT status FROM orders WHERE id=$id', { id: order.id });
  expect(stored?.status).toBe('COMPLETED');
}
async function mine(cookie = customer, query = '') {
  const res = await http('GET', `/coupons/me${query}`, cookie);
  status(res, 200);
  return data<Page>(res);
}
async function credits(ids: number[]) {
  return sql<Credit>('SELECT id, loyalty_user_coupon_id FROM orders WHERE id=ANY($ids::int[]) ORDER BY id', { ids });
}
async function countRewards(owner: number) {
  const [row] = await sql<{ count: number }>('SELECT count(*)::int AS count FROM user_coupons WHERE user_id=$owner', { owner });
  return row!.count;
}
async function orderCount() {
  const [row] = await sql<{ count: number }>('SELECT count(*)::int AS count FROM orders');
  return row!.count;
}
async function unused(id: number) {
  const [row] = await sql<{ is_used: boolean; used_at: Date | null }>('SELECT is_used, used_at FROM user_coupons WHERE id=$id', { id });
  expect(row).toEqual({ is_used: false, used_at: null });
}
async function until<T>(probe: () => Promise<T>, ready: (v: T) => boolean, label: string): Promise<T> {
  const end = Date.now() + 30_000;
  do {
    const value = await probe();
    if (ready(value)) return value;
    await sleep(200);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for actual scheduled job: ${label}. Check NestJS cron logs.`);
}
// Synthetic completed orders only for boundary/negative tests; source address is taken from a real HTTP order.
// The principal eligibility test completes real rentals + a purchase through HTTP.
async function history(owner: number, count: number, rentalFee = 20, discount = 0) {
  // Generated rental_fee is derived from these persisted values; never insert it directly.
  const rows = await sql<{ id: number }>(`INSERT INTO orders (user_id,address_snapshot,order_type,status,discount_amount,security_deposit_total,total_amount)
    SELECT $owner,o.address_snapshot,'RENTAL','COMPLETED',$discount::numeric,
      round($rentalFee::numeric * 0.25, 2),
      $rentalFee::numeric + round($rentalFee::numeric * 0.25, 2) - $discount::numeric
    FROM orders o CROSS JOIN generate_series(1,$count::int) WHERE o.id=$source RETURNING id`,
    { owner, count, rentalFee, discount, source: source.id });
  expect(rows).toHaveLength(count);
  return rows.map(r => r.id).sort((a,b) => a-b);
}
async function newCustomer(kind: 'active' | 'suspended' | 'unverified') {
  const n = ++serial;
  const [u] = await sql<{ id: number }>(`INSERT INTO users (name,email,password,phone,role_id,status,email_verified_at,created_at,updated_at)
    SELECT $name,$email,password,$phone,role_id,'ACTIVE',now(),now(),now() FROM users WHERE id=$source RETURNING id`,
    { name: `Coupon ${kind}`, email: `${marker}-${n}@example.com`, phone: `+963912${String(n).padStart(6,'0')}`, source: customerId });
  if (kind === 'suspended') await sql("UPDATE users SET status='SUSPENDED' WHERE id=$id RETURNING id", { id: u!.id });
  if (kind === 'unverified') await sql('UPDATE users SET email_verified_at=NULL WHERE id=$id RETURNING id', { id: u!.id });
  return u!.id;
}
async function waitCredit(ids: number[]) {
  const rows = await until(() => credits(ids), rows => rows.length === ids.length && rows.every(r => r.loyalty_user_coupon_id !== null), `credit orders ${ids.join(',')}`);
  const rewardIds = [...new Set(rows.map(r => r.loyalty_user_coupon_id!))];
  expect(rewardIds).toHaveLength(1);
  return rewardIds[0]!;
}
async function newCustomerSession() {
  const id = await newCustomer('active');
  const [user] = await sql<{ email: string }>('SELECT email FROM users WHERE id=$id', { id });
  if (!user) throw new Error('Missing customer fixture');
  return { id, cookie: await login(user.email, process.env.SEED_CUSTOMER_PASSWORD!) };
}
async function freshReward(owner = otherId, cookie = other): Promise<Reward> {
  const id = await waitCredit(await history(owner, 5));
  const page = await mine(cookie, '?limit=100');
  const reward = page.items.find(r => r.id === id);
  expect(reward?.status).toBe('AVAILABLE');
  return reward!;
}

beforeAll(async () => {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (process.env.ORDERS_TEST_CONFIRM !== 'YES' || process.env.COUPONS_E2E_CRON !== 'true' || process.env.NODE_ENV !== 'development' ||
    !['postgres:', 'postgresql:'].includes(url.protocol) || !['localhost','127.0.0.1','[::1]'].includes(url.hostname) ||
    !/^\/kart_nard_orders_[0-9a-f]{12}_test$/.test(url.pathname) || ['host','hostaddr','dbname','database','service'].some(k => url.searchParams.has(k))) {
    throw new Error('Run only via the isolated integration runner.');
  }
  const api = new URL(process.env.ORDERS_TEST_API_URL ?? '');
  if (api.protocol !== 'http:' || !['localhost','127.0.0.1','[::1]'].includes(api.hostname)) throw new Error('Local test API required');
  base = api.href.replace(/\/$/, '');
  db = new Sequelize(url.href, { logging: false });
  const [target] = await sql<{ name: string }>('SELECT current_database() AS name');
  expect(target?.name).toBe(url.pathname.slice(1));
  expect(await orderCount(), 'Coupon suite needs a clean database').toBe(0);
  const [category] = await sql<{ id: number }>('SELECT id FROM categories ORDER BY id LIMIT 1');
  if (!category) throw new Error('Missing category fixture');
  categoryId = category.id;
  const a = process.env.ORDERS_TEST_CUSTOMER_EMAIL!, b = process.env.ORDERS_TEST_OTHER_EMAIL!, c = process.env.ORDERS_TEST_ADMIN_EMAIL!;
  const users = await sql<{ id: number; email: string }>('SELECT id,email FROM users WHERE email IN ($a,$b,$c)', { a,b,c });
  customerId = users.find(u=>u.email===a)!.id; otherId = users.find(u=>u.email===b)!.id; adminId = users.find(u=>u.email===c)!.id;
  customer = await login(a, process.env.SEED_CUSTOMER_PASSWORD!);
  other = await login(b, process.env.SEED_CUSTOMER_PASSWORD!);
  admin = await login(c, process.env.ORDERS_TEST_ADMIN_PASSWORD!);
  sourceGame = await game();
  const res = await rental(sourceGame); status(res,201); source = data<Order>(res);
  const [stored] = await sql<{ user_id: number }>('SELECT user_id FROM orders WHERE id=$id', { id: source.id });
  expect(stored?.user_id, 'API must use the same test DB').toBe(customerId);
}, 60_000);

afterAll(async () => { if (db) await db.close(); }); // retain fresh database for diagnosis

describe('Coupons | real scheduler and HTTP lifecycle', () => {
  it('01: four completed rentals + pending purchase do not qualify; completed purchase is the fifth', async () => {
    await completeRental(source);
    const qualified = [source.id];
    for (let i=0; i<3; i++) {
      const res = await rental(await game()); status(res,201);
      const order = data<Order>(res); await completeRental(order); qualified.push(order.id);
    }
    const purchase = await http('POST','/orders',customer,{order_type:'PURCHASE',address:`${marker} / purchase`,items:[{game_id:sourceGame,quantity:1}]});
    status(purchase,201); const fifth = data<Order>(purchase);
    const zero = await history(customerId,1,0);
    const depositOnly = await history(customerId,1,20,20);
    const suspended = await newCustomer('suspended'), unverified = await newCustomer('unverified');
    const excluded = [...zero, ...depositOnly, ...await history(suspended,5), ...await history(unverified,5), ...await history(adminId,5)];
    // B earning a reward is a positive proof that the scheduler has actually run.
    const b = await history(otherId,5); await waitCredit(b);
    expect(await countRewards(customerId)).toBe(0);
    expect((await credits([...qualified, fifth.id, ...excluded])).every(r => r.loyalty_user_coupon_id === null)).toBe(true);
    await change(fifth,'DELIVERED'); await change(fifth,'COMPLETED'); qualified.push(fifth.id);
    const id = await waitCredit(qualified);
    const page = await mine(); expect(page.items).toHaveLength(1);
    const earned = page.items[0]!;
    expect(earned).toMatchObject({ id, user_id:customerId, status:'AVAILABLE', discount_type:'PERCENTAGE', applicable_to:'RENTAL', is_loyalty:true });
    expect(Number(earned.discount_value)).toBe(10); expect(earned.code).toMatch(/^LOYALTY-/);
    const [terms] = await sql<{ valid: boolean; expiry_matches: boolean; once: boolean }>(`SELECT c.valid_until-c.valid_from=interval '720 hours' AS valid,
      uc.expires_at=c.valid_until AS expiry_matches,c.usage_limit=1 AS once FROM user_coupons uc JOIN coupons c ON c.id=uc.coupon_id WHERE uc.id=$id`, {id});
    expect(terms).toEqual({valid:true,expiry_matches:true,once:true});
  });

  it('02: subsequent real cron runs issue two rewards for 11 new orders, retain one, never re-credit old orders', async () => {
    // This scenario creates its own initial reward instead of relying on test 01.
    const owner = await newCustomer('active');
    const observer = await newCustomer('active');
    const initial = await history(owner,5);
    await waitCredit(initial);
    await waitCredit(await history(observer,5));
    const old = await credits(initial);
    const ids = await history(owner,11);
    const rows = await until(() => credits(ids), r => r.filter(x=>x.loyalty_user_coupon_id!==null).length===10, 'two more rewards');
    const groups = new Map<number,number>();
    for(const row of rows) if(row.loyalty_user_coupon_id!==null) groups.set(row.loyalty_user_coupon_id,(groups.get(row.loyalty_user_coupon_id)??0)+1);
    expect([...groups.values()]).toEqual([5,5]); expect(rows[10]!.loyalty_user_coupon_id).toBeNull();
    expect(await credits(old.map(x=>x.id))).toEqual(old);
    expect(await countRewards(observer)).toBe(1); expect(await countRewards(owner)).toBe(3);
    // Complete the remainder on a later tick; the leftover order is not discarded.
    const more = await history(owner,4); await waitCredit([ids[10]!,...more]);
    expect(await countRewards(owner)).toBe(4); expect(await credits(old.map(x=>x.id))).toEqual(old);
  });

  it('03: My Coupons is private; Admin list, filter, pagination, validation and access rules', async () => {
    status(await http('GET','/coupons/me'),401);
    status(await http('GET','/coupons/me',admin),403);
    status(await http('GET','/admin/coupons',customer),403);
    status(await http('POST','/admin/coupons',admin,{}),404);
    // Independent customers for privacy/pagination; the real scheduler issues all rewards.
    const owner = await newCustomerSession();
    const paginated = await newCustomerSession();
    const earned = await freshReward(owner.id, owner.cookie);
    const ids = await history(paginated.id,20);
    await until(() => credits(ids), rows => rows.length === 20 && rows.every(r => r.loyalty_user_coupon_id !== null), 'four pagination rewards');
    expect(await countRewards(paginated.id)).toBe(4);
    const first = await mine(paginated.cookie,'?limit=1&status=AVAILABLE');
    expect(first.items).toHaveLength(1); expect(first.items[0]!.user_id).toBe(paginated.id); expect(first.next_cursor).not.toBeNull();
    const next = await mine(paginated.cookie,`?limit=100&before_id=${first.next_cursor}`);
    expect(next.items).toHaveLength(3); expect(next.items.every(c=>c.user_id===paginated.id && c.id<first.items[0]!.id)).toBe(true);
    const response = await http('GET',`/admin/coupons?user_id=${owner.id}&status=AVAILABLE`,admin); status(response,200);
    const list = data<Page>(response).items; expect(list).toHaveLength(1); expect(list[0]!.id).toBe(earned.id); expect(list[0]).not.toHaveProperty('code');
    for (const q of ['limit=0','limit=101','before_id=-1','status=UNKNOWN','user_id=1']) status(await http('GET',`/coupons/me?${q}`,customer),400);
    status(await http('GET','/admin/coupons?user_id=0',admin),400);
  });

  it('04: real 10% coupon discounts only rental fees; quote and create agree; cannot reuse or steal', async () => {
    const earned = await freshReward();
    expect(Number(earned.discount_value)).toBe(10);
    const g = await game();
    const plain = await rental(g,undefined,other,2); status(plain,201);
    expect(data<Order>(plain)).toMatchObject({rental_fee:20,security_deposit_total:5,total_amount:25,discount_amount:0,user_coupon_id:null});
    const before = await orderCount();
    status(await rental(g,earned.code,customer,2),404); await unused(earned.id);
    status(await http('POST','/orders',other,{order_type:'PURCHASE',address:`${marker} / purchase`,coupon_code:earned.code,items:[{game_id:sourceGame,quantity:1}]}),400);
    await unused(earned.id); expect(await orderCount()).toBe(before);

    // Two games, total rental fee 20.00, deposit 5.00. The deposit is never discounted.
    const second = await game();
    const payload = { ...rentalPayload(g,earned.code), items: [rentalItem(g), rentalItem(second)] };
    const expected = { rental_fee:20, security_deposit_total:5, discount_amount:2, total_amount:23 };
    const expectedItems = [g,second].map(() => ({ subtotal:10, rental_fee:10, security_deposit_total:2.5, total_amount:12.5 }));
    for (let i=0; i<2; i++) {
      const reply = await http('POST','/orders/quote',other,payload); status(reply,200);
      const quote = data<Quote>(reply);
      expect(quote).toMatchObject(expected); expect(quote.items).toMatchObject(expectedItems);
      await unused(earned.id); expect(await orderCount()).toBe(before);
    }
    // A stale/incorrect confirmed amount must roll back coupon redemption as well as the order.
    status(await http('POST','/orders',other,{...payload,expected_total_amount:22.5}),409);
    await unused(earned.id); expect(await orderCount()).toBe(before);
    const discounted = await http('POST','/orders',other,{...payload,expected_total_amount:23}); status(discounted,201);
    const order = data<Order>(discounted);
    expect(order).toMatchObject({...expected,user_coupon_id:earned.id});
    expect(order.items).toMatchObject(expectedItems);
    const [stored] = await sql<{ rental_fee:string; security_deposit_total:string; total_amount:string; discount_amount:string; user_coupon_id:number }>(
      'SELECT rental_fee,security_deposit_total,total_amount,discount_amount,user_coupon_id FROM orders WHERE id=$id',{id:order.id});
    expect(stored).toEqual({rental_fee:'20.00',security_deposit_total:'5.00',total_amount:'23.00',discount_amount:'2.00',user_coupon_id:earned.id});
    const items = await sql<{ rental_fee:string; security_deposit_total:string; total_amount:string }>(
      'SELECT rental_fee,security_deposit_total,total_amount FROM order_items WHERE order_id=$id ORDER BY id',{id:order.id});
    expect(items).toEqual([g,second].map(() => ({rental_fee:'10.00',security_deposit_total:'2.50',total_amount:'12.50'})));
    const detail = await http('GET',`/orders/${order.id}`,other); status(detail,200);
    expect(data<Order>(detail)).toMatchObject(expected);
    const [used] = await sql<{ is_used:boolean; used_at:Date|null }>('SELECT is_used,used_at FROM user_coupons WHERE id=$id',{id:earned.id});
    expect(used?.is_used).toBe(true); expect(used?.used_at).not.toBeNull();
    expect((await mine(other,'?status=USED')).items.some(c=>c.id===earned.id)).toBe(true);
    status(await rental(g,earned.code,other,2),409);
    expect(await orderCount()).toBe(before+1);
  });

  it('05: unavailable stock, invalid code and unmet minimum do not consume a coupon', async () => {
    const reward = await freshReward(); const empty = await game(0); const g = await game();
    const before = await orderCount();
    status(await rental(empty,reward.code,other),409); await unused(reward.id);
    status(await rental(g,'UNKNOWN-COUPON',other),404); await unused(reward.id);
    await sql('UPDATE coupons SET min_order_amount=12 WHERE id=$id RETURNING id',{id:reward.coupon_id});
    status(await http('POST','/orders/quote',other,rentalPayload(g,reward.code)),400); await unused(reward.id);
    status(await rental(g,reward.code,other),400); await unused(reward.id);
    expect(await orderCount()).toBe(before);
    await sql('UPDATE coupons SET min_order_amount=0 WHERE id=$id RETURNING id',{id:reward.coupon_id});
    const accepted = await rental(g,reward.code,other); status(accepted,201);
    expect(data<Order>(accepted)).toMatchObject({rental_fee:10,security_deposit_total:2.5,discount_amount:1,total_amount:11.5});
  });

  it('06: assigned expiry, definition expiry and future validity are enforced by both API and order creation', async () => {
    const g = await game();
    for (const mode of ['assigned','definition','future']) {
      const reward = await freshReward();
      if(mode==='assigned') await sql("UPDATE user_coupons SET expires_at=now()-interval '1 second' WHERE id=$id RETURNING id",{id:reward.id});
      if(mode==='definition') await sql("UPDATE coupons SET valid_from=now()-interval '2 days',valid_until=now()-interval '1 day' WHERE id=$id RETURNING id",{id:reward.coupon_id});
      if(mode==='future') await sql("UPDATE coupons SET valid_from=now()+interval '1 day' WHERE id=$id RETURNING id",{id:reward.coupon_id});
      const before = await orderCount();
      expect((await mine(other,`?limit=100&status=${mode==='future'?'SCHEDULED':'EXPIRED'}`)).items.some(c=>c.id===reward.id)).toBe(true);
      status(await rental(g,reward.code,other),409); await unused(reward.id); expect(await orderCount()).toBe(before);
    }
  });

  it('07: only Admin can deactivate an earned coupon; inactive reward cannot be redeemed or regenerated', async () => {
    const reward = await freshReward();
    const path = `/admin/coupons/${reward.coupon_id}/deactivate`;
    status(await http('PATCH',path,other),403);
    status(await http('PATCH','/admin/coupons/2147483647/deactivate',admin),404);
    status(await http('PATCH','/admin/coupons/0/deactivate',admin),400);
    status(await http('PATCH',path,admin),200);
    expect((await mine(other,'?status=INACTIVE')).items.some(c=>c.id===reward.id)).toBe(true);
    const g = await game(); const before = await orderCount();
    status(await rental(g,reward.code,other),409); await unused(reward.id); expect(await orderCount()).toBe(before);
    const old = await countRewards(otherId);
    // Another customer's next scheduled reward proves a later tick happened.
    await waitCredit(await history(await newCustomer('active'),5));
    expect(await countRewards(otherId)).toBe(old);
  });

  it('08: two simultaneous order requests using one generated coupon create exactly one order', async () => {
    const reward = await freshReward(); const g = await game(); const before = await orderCount();
    const replies = await Promise.all([rental(g,reward.code,other),rental(g,reward.code,other)]);
    expect(replies.map(r=>r.status).sort()).toEqual([201,409]);
    expect(data<Order>(replies.find(r=>r.status===201)!).total_amount).toBe(11.5);
    expect(await orderCount()).toBe(before+1);
    const [row] = await sql<{ count:number }>('SELECT count(*)::int AS count FROM orders WHERE user_coupon_id=$id',{id:reward.id});
    expect(row?.count).toBe(1);
  });

  it('09: order insert failure after coupon application rolls back redemption and permits retry', async () => {
    const reward = await freshReward(); const g = await game(); const before = await orderCount();
    // Force failure after OrderCouponService.markCouponUsed, inside the real order transaction.
    await db.query(`CREATE FUNCTION e2e_fail_redemption() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.user_coupon_id = ${reward.id} THEN RAISE EXCEPTION 'Intentional order insert failure'; END IF;
      RETURN NEW; END; $$`);
    await db.query('CREATE TRIGGER e2e_fail_redemption BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION e2e_fail_redemption()');
    try {
      status(await rental(g,reward.code,other),500);
      await unused(reward.id); expect(await orderCount()).toBe(before);
      const [inventory] = await sql<{ rented_quantity:number }>('SELECT rented_quantity FROM games WHERE id=$id',{id:g});
      expect(inventory?.rented_quantity).toBe(0);
    } finally {
      await db.query('DROP TRIGGER e2e_fail_redemption ON orders');
      await db.query('DROP FUNCTION e2e_fail_redemption()');
    }
    status(await rental(g,reward.code,other),201);
    expect(await orderCount()).toBe(before+1);
  });

  it('10: advisory lock prevents another scheduled worker from issuing rewards concurrently', async () => {
    const owner = await newCustomer('active');
    const tx = await db.transaction();
    let ids: number[] = [];
    try {
      await db.query('SELECT pg_advisory_xact_lock(7012026,1)', { transaction: tx });
      // Insert via a separate connection so the eligible orders are visible to the job.
      ids = await history(owner,5);
      await sleep(5000); // at least two accelerated schedule intervals
      expect(await countRewards(owner)).toBe(0);
      expect((await credits(ids)).every(r=>r.loyalty_user_coupon_id===null)).toBe(true);
    } finally { await tx.rollback(); }
    await waitCredit(ids); expect(await countRewards(owner)).toBe(1);
  });

  it('11: a real cron failure rolls back definitions, assignments and credits; next tick retries successfully', async () => {
    const owner = await newCustomer('active');
    const [initial] = await sql<{ count:number }>('SELECT count(*)::int AS count FROM coupons');
    // Sequence increments survive rollback, proving that the real job attempted the failed write.
    await db.query('CREATE SEQUENCE e2e_coupon_attempt');
    await db.query(`CREATE FUNCTION e2e_fail_coupon() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.loyalty_user_coupon_id IS NOT NULL AND OLD.user_id = ${owner} THEN
        PERFORM nextval('e2e_coupon_attempt'); RAISE EXCEPTION 'Intentional coupon E2E rollback';
      END IF; RETURN NEW; END; $$`);
    await db.query('CREATE TRIGGER e2e_fail_coupon BEFORE UPDATE OF loyalty_user_coupon_id ON orders FOR EACH ROW EXECUTE FUNCTION e2e_fail_coupon()');
    let ids: number[] = [];
    try {
      ids = await history(owner,5);
      await until(async()=> (await sql<{ is_called:boolean }>('SELECT is_called FROM e2e_coupon_attempt'))[0]!.is_called, Boolean, 'intentional failed cron attempt');
      expect(await countRewards(owner)).toBe(0);
      expect((await credits(ids)).every(r=>r.loyalty_user_coupon_id===null)).toBe(true);
      const [after] = await sql<{ count:number }>('SELECT count(*)::int AS count FROM coupons');
      expect(after?.count).toBe(initial?.count);
    } finally {
      await db.query('DROP TRIGGER e2e_fail_coupon ON orders');
      await db.query('DROP FUNCTION e2e_fail_coupon()');
      await db.query('DROP SEQUENCE e2e_coupon_attempt');
    }
    await waitCredit(ids); expect(await countRewards(owner)).toBe(1);
  });
});
