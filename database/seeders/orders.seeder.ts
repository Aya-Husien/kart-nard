import { QueryTypes, type QueryInterface } from 'sequelize';

const CUSTOMER_EMAILS = ['omar.ali@example.com', 'khaled.saleh@example.com'];
const ADMIN_EMAIL = 'ad-a@gmail.com';
const DURATION = 3;
const MARKER = '[kart-nard:demo-orders:v1]';

type Account = { id: number; email: string; role: string; status: string };
type Fixture = { id: number; status: string; order_type: string };
type Item = { id: number; game_id: number; quantity: number; status: string; item_type: string };
type Id = { id: number };
type Game = { id: number; name: string };

// Historical completed rentals of one undamaged copy. No current stock changes.
// Do not run against production: these records grant review eligibility.
export async function up({ context, reset = false }: { context: QueryInterface; reset?: boolean }): Promise<void> {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    // Serialize concurrent runs of this fixture seeder.
    await db.query('SELECT pg_advisory_xact_lock(41862, 1)', { transaction });
    const accounts = await db.query<Account>(`
      SELECT u.id, u.email, r.name AS role, u.status::text AS status
      FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.email IN (:emails) ORDER BY u.id FOR SHARE OF u, r
    `, { replacements: { emails: [...CUSTOMER_EMAILS, ADMIN_EMAIL] }, type: QueryTypes.SELECT, transaction });
    const byEmail = new Map(accounts.map((account) => [account.email, account]));
    function requireAccount(email: string, role: string): Account {
      const account = byEmail.get(email);
      if (!account || account.status !== 'ACTIVE' || account.role !== role) {
        throw new Error(`Expected active ${role} with email ${email}. Run the customers seeder first.`);
      }
      return account;
    }
    const customerIds = CUSTOMER_EMAILS.map((email) => requireAccount(email, 'CUSTOMER').id);
    const adminId = requireAccount(ADMIN_EMAIL, 'ADMIN').id;
    const [schema] = await db.query<{ has_status: boolean; has_dates: boolean; address_text: boolean }>(`
      SELECT
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='rentals' AND column_name='status') AS has_status,
        (SELECT count(*)=2 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='order_items' AND column_name IN ('requested_start_date','requested_end_date')) AS has_dates,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='orders' AND column_name='address_snapshot' AND data_type='text') AS address_text
    `, { type: QueryTypes.SELECT, transaction });
    if (!schema?.has_dates || !schema.address_text) throw new Error('Run the Orders address and booking migrations first');

    for (const userId of customerIds) {
      const address = `${MARKER} customer=${userId}; Damascus, demo address`;
      const fixtures = await db.query<Fixture>(`
        SELECT id, status::text, order_type::text FROM orders
        WHERE user_id=:userId AND address_snapshot=:address ORDER BY id FOR UPDATE
      `, { replacements: { userId, address }, type: QueryTypes.SELECT, transaction });
      if (fixtures.length > 1) throw new Error(`Duplicate fixture markers for user ${userId}; inspect manually`);
      let gameId: number | undefined;
      if (fixtures.length) {
        const fixture = fixtures[0];
        if (!reset) {
          console.log(`Customer ${userId}: demo order ${fixture.id} already exists (kept)`);
          continue;
        }
        // Reset ONLY the exact fixture, preserving the original user/game pair.
        const items = await db.query<Item>(`
          SELECT id, game_id, quantity, status::text, item_type::text FROM order_items
          WHERE order_id=:id ORDER BY id FOR UPDATE
        `, { replacements: { id: fixture.id }, type: QueryTypes.SELECT, transaction });
        const item = items[0];
        if (fixture.status !== 'COMPLETED' || fixture.order_type !== 'RENTAL' || items.length !== 1 ||
          !item || item.status !== 'COMPLETED' || item.item_type !== 'RENTAL' || item.quantity !== 1) {
          throw new Error(`Fixture ${fixture.id} has changed; refusing reset`);
        }
        gameId = item.game_id;
        const game = await db.query<Id>('SELECT id FROM games WHERE id=:gameId FOR UPDATE', {
          replacements: { gameId }, type: QueryTypes.SELECT, transaction,
        });
        if (!game.length) throw new Error('Fixture game missing');
        const rentals = await db.query<Id>(`
          SELECT id FROM rentals WHERE order_item_id=:itemId AND actual_return_date IS NOT NULL FOR UPDATE
        `, { replacements: { itemId: item.id }, type: QueryTypes.SELECT, transaction });
        if (rentals.length !== 1) throw new Error('Fixture rental has changed; refusing reset');
        const rentalId = rentals[0].id;
        const inspections = await db.query<Id>(`
          SELECT id FROM return_inspections WHERE rental_id=:rentalId AND condition='GOOD'
            AND good_quantity=1 AND damaged_quantity=0 AND notes=:marker FOR UPDATE
        `, { replacements: { rentalId, marker: MARKER }, type: QueryTypes.SELECT, transaction });
        if (inspections.length !== 1) throw new Error('Fixture inspection has changed; refusing reset');
        const extensions = await db.query<Id>('SELECT id FROM rental_extensions WHERE rental_id=:rentalId LIMIT 1', {
          replacements: { rentalId }, type: QueryTypes.SELECT, transaction,
        });
        if (extensions.length) throw new Error('Fixture has extensions; refusing reset');
        // Child rows first. Any unexpected FK dependency rolls back the transaction.
        await db.query('DELETE FROM return_inspections WHERE id=:id', { replacements: { id: inspections[0].id }, transaction });
        await db.query('DELETE FROM rentals WHERE id=:rentalId', { replacements: { rentalId }, transaction });
        await db.query('DELETE FROM order_items WHERE id=:id', { replacements: { id: item.id }, transaction });
        await db.query('DELETE FROM orders WHERE id=:id', { replacements: { id: fixture.id }, transaction });
      } else {
        // Pick an active game without an existing review from this customer.
        // Prefer a game without other completed items so the fixture proves eligibility.
        const [game] = await db.query<Game>(`
          SELECT g.id, g.name FROM games g WHERE g.status='ACTIVE' AND g.stock_quantity>0
            AND NOT EXISTS (SELECT 1 FROM reviews rv WHERE rv.user_id=:userId AND rv.game_id=g.id)
          ORDER BY EXISTS (SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id
            WHERE o.user_id=:userId AND oi.game_id=g.id AND oi.status='COMPLETED'), g.id
          LIMIT 1 FOR UPDATE OF g
        `, { replacements: { userId }, type: QueryTypes.SELECT, transaction });
        if (!game) throw new Error(`No active stocked, unreviewed game available for customer ${userId}`);
        gameId = game.id;
      }
      // Insert using the actual daily price. PostgreSQL handles exact decimal math.
      // Date arithmetic is anchored to the same Damascus calendar as the booking policy.
      const rows = await db.query<{ order_id: number; item_id: number; rental_id: number }>(`
        WITH dates AS (
          SELECT (now() AT TIME ZONE 'Asia/Damascus')::date - 10 AS start_day
        ), new_order AS (
          INSERT INTO orders (user_id, address_id, address_snapshot, user_coupon_id, order_type,
            status, discount_amount, total_amount, created_at, updated_at)
          SELECT :userId, NULL, :address, NULL, 'RENTAL', 'COMPLETED', 0,
            g.rental_price_per_day * :duration,
            ((d.start_day-1)::timestamp AT TIME ZONE 'Asia/Damascus'),
            ((d.start_day + CAST(:duration AS INTEGER))::timestamp AT TIME ZONE 'Asia/Damascus')
          FROM games g CROSS JOIN dates d WHERE g.id=:gameId
          RETURNING id
        ), new_item AS (
          INSERT INTO order_items (order_id, game_id, quantity, unit_price, item_type, rental_duration,
            subtotal, status, requested_start_date, requested_end_date)
          SELECT o.id, g.id, 1, g.rental_price_per_day, 'RENTAL', :duration,
            g.rental_price_per_day * :duration, 'COMPLETED', d.start_day, d.start_day + CAST(:duration AS INTEGER)
          FROM new_order o CROSS JOIN dates d CROSS JOIN games g WHERE g.id=:gameId
          RETURNING id, order_id
        ), new_rental AS (
          INSERT INTO rentals (order_item_id, start_date, due_date, actual_return_date, created_at${schema.has_status ? ', status' : ''})
          SELECT i.id, (d.start_day::timestamp AT TIME ZONE 'Asia/Damascus'),
            ((d.start_day + CAST(:duration AS INTEGER))::timestamp AT TIME ZONE 'Asia/Damascus'),
            ((d.start_day + CAST(:duration AS INTEGER))::timestamp AT TIME ZONE 'Asia/Damascus'),
            (d.start_day::timestamp AT TIME ZONE 'Asia/Damascus')${schema.has_status ? ", 'RETURNED'" : ''}
          FROM new_item i CROSS JOIN dates d RETURNING id, order_item_id
        ), inspection AS (
          INSERT INTO return_inspections (rental_id, condition, notes, good_quantity, damaged_quantity, inspected_by, created_at)
          SELECT r.id, 'GOOD', :marker, 1, 0, :adminId,
            ((d.start_day + CAST(:duration AS INTEGER))::timestamp AT TIME ZONE 'Asia/Damascus')
          FROM new_rental r CROSS JOIN dates d RETURNING rental_id
        )
        SELECT i.order_id, i.id AS item_id, r.id AS rental_id FROM new_item i
        JOIN new_rental r ON r.order_item_id=i.id JOIN inspection s ON s.rental_id=r.id
      `, { replacements: { userId, address, gameId, duration: DURATION, adminId, marker: MARKER }, type: QueryTypes.SELECT, transaction });
      if (rows.length !== 1) throw new Error('Expected exactly one completed rental fixture');
      console.log(`Customer ${userId}: game=${gameId}, order=${rows[0].order_id}, item=${rows[0].item_id}, rental=${rows[0].rental_id}`);
    }
  });
}
