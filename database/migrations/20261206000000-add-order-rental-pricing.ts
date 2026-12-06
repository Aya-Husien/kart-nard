import type { QueryInterface } from 'sequelize';

type Input = QueryInterface | { context: QueryInterface };
const qi = (input: Input) => 'context' in input ? input.context : input;

export async function up(input: Input): Promise<void> {
  const db = qi(input).sequelize;
  await db.transaction(async (transaction) => {
    // No historical deposit was recorded. Never infer it from today's game price.
    await db.query(`
      ALTER TABLE order_items
        ADD COLUMN security_deposit_total numeric(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN rental_fee numeric(12,2) GENERATED ALWAYS AS
          (CASE WHEN item_type = 'RENTAL' THEN subtotal ELSE 0 END) STORED,
        ADD COLUMN total_amount numeric(14,2) GENERATED ALWAYS AS (subtotal + security_deposit_total) STORED,
        ADD CONSTRAINT order_items_security_deposit_valid CHECK (
          security_deposit_total >= 0 AND security_deposit_total <> 'NaN'::numeric
          AND (security_deposit_total = 0 OR (item_type = 'RENTAL'
            AND security_deposit_total = round(subtotal * 0.25, 2))));
      ALTER TABLE orders
        ADD COLUMN security_deposit_total numeric(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN rental_fee numeric(14,2) GENERATED ALWAYS AS
          (CASE WHEN order_type = 'RENTAL' THEN total_amount - security_deposit_total + discount_amount ELSE 0 END) STORED,
        ADD CONSTRAINT orders_security_deposit_valid CHECK (
          security_deposit_total >= 0 AND security_deposit_total <> 'NaN'::numeric
          AND security_deposit_total <= total_amount
          AND (order_type = 'RENTAL' OR security_deposit_total = 0)
          AND (subscription_id IS NULL OR security_deposit_total = 0));
    `, { transaction });
  });
}

export async function down(input: Input): Promise<void> {
  const db = qi(input).sequelize;
  await db.transaction(async (transaction) => {
    // Refuse rollback once deposit data exists: dropping it would change financial history.
    await db.query(`
      LOCK TABLE orders, order_items IN ACCESS EXCLUSIVE MODE;
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM orders WHERE security_deposit_total <> 0)
           OR EXISTS (SELECT 1 FROM order_items WHERE security_deposit_total <> 0)
           THEN
          RAISE EXCEPTION 'Cannot remove recorded security deposits';
        END IF;
      END $$;
      ALTER TABLE orders DROP CONSTRAINT orders_security_deposit_valid,
        DROP COLUMN rental_fee, DROP COLUMN security_deposit_total;
      ALTER TABLE order_items DROP CONSTRAINT order_items_security_deposit_valid,
        DROP COLUMN total_amount, DROP COLUMN rental_fee,
        DROP COLUMN security_deposit_total;
    `, { transaction });
  });
}
