import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { QueryTypes, Sequelize } from 'sequelize';
import { ISSUE_LOYALTY_SQL, COUPON_STATUS_SQL } from '../src/modules/coupons/coupons.sql.js';

// Run explicitly against a test DB. Temporary tables shadow application tables;
// no real orders, users or coupons are modified.
const url = process.env.COUPONS_TEST_DATABASE_URL;

await test('loyalty SQL: eligibility, rollback, repeat rewards and coupon expiry', { skip: !url }, async () => {
  const db = new Sequelize(url!, { logging: false });
  try {
    await db.transaction(async (transaction) => {
      await db.query(`
        CREATE TEMP TABLE roles (id int PRIMARY KEY, name text) ON COMMIT DROP;
        CREATE TEMP TABLE users (id int PRIMARY KEY, role_id int REFERENCES roles(id),
          status text, email_verified_at timestamptz) ON COMMIT DROP;
        CREATE TEMP TABLE coupons (id serial PRIMARY KEY, name text, discount_type text,
          discount_value numeric(12,2), min_order_amount numeric(12,2), applicable_to text,
          usage_limit int, valid_from timestamptz, valid_until timestamptz, status text) ON COMMIT DROP;
        CREATE TEMP TABLE user_coupons (id serial PRIMARY KEY, user_id int REFERENCES users(id),
          coupon_id int REFERENCES coupons(id), code text UNIQUE, is_used boolean,
          expires_at timestamptz, used_at timestamptz, created_at timestamptz DEFAULT now()) ON COMMIT DROP;
        CREATE TEMP TABLE orders (id serial PRIMARY KEY, user_id int REFERENCES users(id),
          order_type text, status text, total_amount numeric(12,2), security_deposit_total numeric(12,2) NOT NULL DEFAULT 0,
          loyalty_user_coupon_id int REFERENCES user_coupons(id)) ON COMMIT DROP;
        INSERT INTO roles VALUES (1,'CUSTOMER'), (2,'ADMIN');
        INSERT INTO users VALUES (1,1,'ACTIVE',now()), (2,1,'ACTIVE',now()),
          (3,1,'SUSPENDED',now()), (4,2,'ACTIVE',now()), (5,1,'ACTIVE',NULL);
        INSERT INTO orders (user_id,order_type,status,total_amount)
        SELECT 1, CASE WHEN n % 2 = 0 THEN 'PURCHASE' ELSE 'RENTAL' END, 'COMPLETED', 20
          FROM generate_series(1,11) n;
        INSERT INTO orders (user_id,order_type,status,total_amount)
        SELECT 2,'RENTAL','COMPLETED',20 FROM generate_series(1,4);
        INSERT INTO orders (user_id,order_type,status,total_amount)
          VALUES (2,'RENTAL','PENDING',20),(2,'RENTAL','COMPLETED',0);
        INSERT INTO orders (user_id,order_type,status,total_amount,security_deposit_total)
          VALUES (2,'RENTAL','COMPLETED',50,50);
        INSERT INTO orders (user_id,order_type,status,total_amount)
        SELECT u,'RENTAL','COMPLETED',20 FROM generate_series(3,5) u CROSS JOIN generate_series(1,5);
      `, { transaction });
      const issue = async () => {
        const [result] = await db.query<{issued: number; credited: number}>(ISSUE_LOYALTY_SQL, {
          type: QueryTypes.SELECT, transaction, bind: {
            ordersRequired: 5, discountPercent: 10, validityDays: 30,
            minOrderAmount: '0.00', batchSize: 100,
          },
        });
        return result;
      };
      await db.query('SAVEPOINT before_issue', { transaction });
      assert.deepEqual(await issue(), { issued: 1, credited: 5 });
      await db.query('ROLLBACK TO SAVEPOINT before_issue', { transaction });
      const [rolledBack] = await db.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM user_coupons', { type: QueryTypes.SELECT, transaction });
      assert.equal(rolledBack?.count, 0);
      assert.deepEqual(await issue(), { issued: 1, credited: 5 });
      assert.deepEqual(await issue(), { issued: 1, credited: 5 });
      assert.deepEqual(await issue(), { issued: 0, credited: 0 });
      const credits = await db.query<{user_id: number; count: number}>(`
        SELECT user_id, COUNT(*)::int AS count FROM orders
        WHERE loyalty_user_coupon_id IS NOT NULL GROUP BY user_id`, {type: QueryTypes.SELECT, transaction});
      assert.deepEqual(credits, [{user_id: 1, count: 10}]);
      const issued = await db.query<{id: number; user_id: number; status: string; exact_days: boolean; rental_only: boolean}>(`
        SELECT uc.id, uc.user_id, ${COUPON_STATUS_SQL} AS status,
          c.valid_until - c.valid_from = interval '720 hours' AS exact_days,
          c.applicable_to = 'RENTAL' AND c.usage_limit = 1 AND c.discount_value = 10 AS rental_only
        FROM user_coupons uc JOIN coupons c ON c.id = uc.coupon_id ORDER BY uc.id`,
        {type: QueryTypes.SELECT, transaction});
      assert.equal(issued.length, 2);
      assert.ok(issued.every(r => r.user_id === 1 && r.status === 'AVAILABLE' && r.exact_days && r.rental_only));
      await db.query('UPDATE user_coupons SET expires_at = now() WHERE id = $id',
        {transaction, bind: {id: issued[0]!.id}});
      await db.query('UPDATE user_coupons SET is_used = true, used_at = now() WHERE id = $id',
        {transaction, bind: {id: issued[1]!.id}});
      const states = await db.query<{status: string}>(`SELECT ${COUPON_STATUS_SQL} AS status
        FROM user_coupons uc JOIN coupons c ON c.id = uc.coupon_id ORDER BY uc.id`,
        {type: QueryTypes.SELECT, transaction});
      assert.deepEqual(states.map(r => r.status), ['EXPIRED', 'USED']);
      assert.deepEqual(await issue(), { issued: 0, credited: 0 });
    });
  } finally {
    await db.close();
  }
});
