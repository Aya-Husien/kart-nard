import 'dotenv/config';
import {
  Sequelize,
  QueryTypes,
  type Transaction,
  type QueryInterface,
} from 'sequelize';

// Standalone, intentionally excluded from the normal seed runner.
// Local development only. No deletes, no changes to existing games or orders.
const PREFIX = '[kart-nard:statistics-demo:v1]';
const DAY = 86_400_000;
type Game = { id: number; name: string; purchase_price: string; rental_price_per_day: string };
type User = { id: number };
type Spec = {
  key: string; user_id: number; game_id: number; order_type: 'RENTAL' | 'PURCHASE';
  status: 'COMPLETED' | 'DELIVERED' | 'PENDING' | 'CONFIRMED' | 'PROCESSING' | 'DELIVERING';
  quantity: number; duration: number | null; start_day: string | null; end_day: string | null;
  start_at: string | null; created_at: string; fulfilled_at: string | null;
};
const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit' });
function day(date: Date): string {
  const parts = dateFormatter.formatToParts(date);
  return ['year', 'month', 'day'].map(k => parts.find(p => p.type === k)!.value).join('-');
}
const shift = (date: Date, n: number) => new Date(date.getTime() + n * DAY);
function addCalendarDays(value: string, n: number): string {
  return shift(new Date(`${value}T00:00:00Z`), n).toISOString().slice(0, 10);
}

export async function seedStatistics(db: Sequelize): Promise<void> {
  await db.transaction(async (transaction: Transaction) => {
    const select = <T extends object>(sql: string, bind: Record<string, string | number> = {}) =>
      db.query<T>(sql, { type: QueryTypes.SELECT, bind, transaction });
    const exec = (sql: string, bind: Record<string, string | number> = {}) => db.query(sql, { bind, transaction });
    await exec("SET LOCAL lock_timeout = '5s'");
    await exec("SET LOCAL statement_timeout = '30s'");
    await exec('SELECT pg_advisory_xact_lock(861923, 103)');
    const [existing] = await select<{ games: boolean; orders: boolean }>(`SELECT
      EXISTS(SELECT 1 FROM games WHERE name LIKE $prefix) AS games,
      EXISTS(SELECT 1 FROM orders WHERE address_snapshot LIKE $prefix) AS orders`, { prefix: `${PREFIX}%` });
    if (existing?.games || existing?.orders) {
      console.log('Statistics demo data already exists (or was partially removed). No changes made.');
      return;
    }
    const customers = await select<User>(`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id
      WHERE r.name='CUSTOMER' AND u.status='ACTIVE' ORDER BY u.id LIMIT 8`);
    const [admin] = await select<User>(`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id
      WHERE r.name='ADMIN' AND u.status='ACTIVE' ORDER BY u.id LIMIT 1`);
    if (customers.length < 2 || !admin) throw new Error('Seed at least two active customers and one admin first.');

    // Reuse the current game schema and category IDs, but create isolated demo games.
    const games = await select<Game>(`WITH templates AS (
      SELECT DISTINCT ON (category_id) id,category_id,name,description,purchase_price,rental_price_per_day,
        min_age,level_game,min_players,max_players,play_duration_minutes,subscription_tier
      FROM games WHERE status='ACTIVE' AND purchase_price>0 AND rental_price_per_day>0
      ORDER BY category_id,id
    ), chosen AS (SELECT * FROM templates ORDER BY category_id LIMIT 6), inserted AS (
      INSERT INTO games(name,description,category_id,purchase_price,rental_price_per_day,stock_quantity,rented_quantity,
        status,min_age,level_game,min_players,max_players,play_duration_minutes,subscription_tier,created_at,updated_at)
      SELECT $prefix || ' ' || left(name,45) || ' #' || id,description,category_id,purchase_price,rental_price_per_day,100,0,
        'ACTIVE',min_age,level_game,min_players,max_players,play_duration_minutes,subscription_tier,now()-interval '80 days',now()
      FROM chosen RETURNING id,name,purchase_price,rental_price_per_day
    ) SELECT id,name,purchase_price,rental_price_per_day FROM inserted ORDER BY id`, { prefix: PREFIX });
    if (games.length < 3) throw new Error('Seed active games from at least three categories first.');

    const now = new Date();
    const specs: Spec[] = [];
    function add(game: Game, user: User, kind: Spec['order_type'], status: Spec['status'], quantity: number, when: Date, duration: number | null) {
      const executed = status === 'COMPLETED' || status === 'DELIVERED';
      const start = kind === 'RENTAL' ? day(when) : null;
      specs.push({
        key: `${PREFIX}:${specs.length + 1}`, user_id: user.id, game_id: game.id, order_type: kind, status, quantity, duration,
        start_day: start, end_day: start && duration ? addCalendarDays(start, duration) : null,
        start_at: kind === 'RENTAL' && executed ? when.toISOString() : null,
        created_at: (executed ? (day(when) === day(now) ? when : shift(when, -1)) : now).toISOString(), fulfilled_at: executed ? when.toISOString() : null
      });
    }
    games.forEach((game, i) => {
      // Different demand patterns across 75 days. Every purchase has an earlier
      // completed rental for the same customer/game, as required by Kart Nard.
      for (let n = 0; n < 15 - i; n++) {
        const user = customers[(n + i * 2) % customers.length]!;
        const start = shift(now, -(4 + n * 5 + i % 2));
        add(game, user, 'RENTAL', 'COMPLETED', i === games.length - 1 ? 1 : i === games.length - 2 ? 1 + (n + i) % 2 : 1 + (n + i) % 3, start, 2);
        if ((n + i) % 3 !== 2) add(game, user, 'PURCHASE', 'COMPLETED', 1 + (n % 2), shift(start, 3), null);
      }
      // Current-month executed data even on the first day of a month.
      const user = customers[(i * 2) % customers.length]!;
      add(game, user, 'PURCHASE', 'COMPLETED', 1, now, null);
      if (i < games.length - 1) {
        add(game, user, 'RENTAL', 'DELIVERED', 1, shift(now, i === games.length - 2 ? -2 : -5), i === games.length - 2 ? 1 : 3); // overdue
        if (i < games.length - 2) {
          add(game, customers[(i + 1) % customers.length]!, 'RENTAL', 'DELIVERED', 1, now, 3);
          if (i === 0) add(game, user, 'RENTAL', 'DELIVERED', 1, shift(now, -2), 2); // due today
          add(game, customers[(i + 2) % customers.length]!, 'RENTAL', (['PENDING', 'CONFIRMED', 'PROCESSING', 'DELIVERING'] as const)[i % 4]!, 1, shift(now, 4), 2);
        }
      }
    });
    // Parent PROCESSING corresponds to item PREPARING. Same type, one item per order.
    const rows = JSON.stringify(specs);
    // Use separate set-based statements inside one transaction so FK and
    // duration triggers can see rows inserted by previous statements.
    await exec(`CREATE TEMP TABLE kn_statistics_seed_specs ON COMMIT DROP AS
      SELECT x.*, CASE WHEN x.order_type='RENTAL' THEN g.rental_price_per_day ELSE g.purchase_price END AS unit_price
      FROM jsonb_to_recordset($rows::jsonb) AS x(key text,user_id int,game_id int,order_type text,status text,
        quantity int,duration int,start_day date,end_day date,start_at timestamptz,created_at timestamptz,fulfilled_at timestamptz)
      JOIN games g ON g.id=x.game_id`, { rows });
    const countInsert = async (sql: string, bind: Record<string, string | number> = {}): Promise<number> => {
      const [row] = await select<{ count: number }>(`WITH inserted AS (${sql} RETURNING id) SELECT count(*)::int AS count FROM inserted`, bind);
      return row?.count ?? 0;
    };
    const ordersCount = await countInsert(`INSERT INTO orders(user_id,address_id,address_snapshot,user_coupon_id,order_type,status,discount_amount,total_amount,created_at,updated_at,fulfilled_at)
      SELECT s.user_id,NULL,s.key,NULL,
        (jsonb_populate_record(NULL::orders,jsonb_build_object('order_type',s.order_type))).order_type,
        (jsonb_populate_record(NULL::orders,jsonb_build_object('status',s.status))).status,
        0,s.unit_price*s.quantity*coalesce(s.duration,1),s.created_at,
        CASE WHEN s.status='COMPLETED' AND s.order_type='RENTAL' THEN s.start_at+s.duration*interval '24 hours'
             ELSE coalesce(s.fulfilled_at,s.created_at) END,s.fulfilled_at
      FROM kn_statistics_seed_specs s`);
    const itemsCount = await countInsert(`INSERT INTO order_items(order_id,game_id,quantity,unit_price,item_type,rental_duration,subtotal,status,requested_start_date,requested_end_date)
      SELECT o.id,s.game_id,s.quantity,s.unit_price,
        (jsonb_populate_record(NULL::order_items,jsonb_build_object('item_type',s.order_type))).item_type,
        s.duration,s.unit_price*s.quantity*coalesce(s.duration,1),
        (jsonb_populate_record(NULL::order_items,jsonb_build_object('status',CASE WHEN s.status='PROCESSING' THEN 'PREPARING' ELSE s.status END))).status,
        s.start_day,s.end_day
      FROM kn_statistics_seed_specs s JOIN orders o ON o.address_snapshot=s.key`);
    const rentalsCount = await countInsert(`INSERT INTO rentals(order_item_id,start_date,due_date,actual_return_date,created_at)
      SELECT i.id,s.start_at,s.start_at+s.duration*interval '24 hours',
        CASE WHEN s.status='COMPLETED' THEN s.start_at+s.duration*interval '24 hours' ELSE NULL END,s.start_at
      FROM kn_statistics_seed_specs s JOIN orders o ON o.address_snapshot=s.key JOIN order_items i ON i.order_id=o.id
      WHERE s.order_type='RENTAL' AND s.status IN ('DELIVERED','COMPLETED')`);
    const inspectionsCount = await countInsert(`INSERT INTO return_inspections(rental_id,condition,notes,good_quantity,damaged_quantity,inspected_by,created_at)
      SELECT r.id,'GOOD',NULL,i.quantity,0,$adminId,r.actual_return_date
      FROM kn_statistics_seed_specs s JOIN orders o ON o.address_snapshot=s.key JOIN order_items i ON i.order_id=o.id
      JOIN rentals r ON r.order_item_id=i.id WHERE s.order_type='RENTAL' AND s.status='COMPLETED'`, { adminId: admin.id });
    if (ordersCount !== specs.length || itemsCount !== specs.length ||
      rentalsCount !== specs.filter(s => s.order_type === 'RENTAL' && s.fulfilled_at).length ||
      inspectionsCount !== specs.filter(s => s.order_type === 'RENTAL' && s.status === 'COMPLETED').length) {
      throw new Error('Unexpected statistics demo insert counts; rolled back.');
    }
    // Reconstruct opening inventory for these isolated games only. Final stock
    // is opening stock minus sold copies; completed GOOD rentals do not reduce it.
    const balances = games.map((game, i) => {
      const owned = specs.filter(s => s.game_id === game.id);
      const sold = owned.filter(s => s.order_type === 'PURCHASE' && s.fulfilled_at).reduce((a, s) => a + s.quantity, 0);
      const rented = owned.filter(s => s.order_type === 'RENTAL' && s.status === 'DELIVERED').reduce((a, s) => a + s.quantity, 0);
      const finalStock = i === games.length - 1 ? 0 : i === games.length - 2 ? 2 : 14 + i * 3;
      return { id: game.id, opening_stock: finalStock + sold, sold, rented };
    });
    await exec(`UPDATE games g SET stock_quantity=b.opening_stock-b.sold,rented_quantity=b.rented,updated_at=now()
      FROM jsonb_to_recordset($balances::jsonb) AS b(id int,opening_stock int,sold int,rented int) WHERE g.id=b.id`, { balances: JSON.stringify(balances) });
    console.log(`Statistics demo: ${games.length} games, ${ordersCount} orders, ${rentalsCount} rentals, ${inspectionsCount} inspections.`);
  });
}

export async function up({
  context,
}: {
  context: QueryInterface;
}): Promise<void> {
  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error('DATABASE_URL is missing');
  }

  const parsed = new URL(url);

  if (
    !['development', 'test'].includes(process.env.NODE_ENV ?? '') ||
    !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  ) {
    throw new Error(
      'Statistics seeding is restricted to local development/test databases',
    );
  }

  await seedStatistics(context.sequelize);
}