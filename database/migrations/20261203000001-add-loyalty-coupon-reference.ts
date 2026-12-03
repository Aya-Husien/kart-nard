import type { QueryInterface } from 'sequelize';

type MigrationInput = QueryInterface | { context: QueryInterface };

export async function up(input: MigrationInput): Promise<void> {
  const qi = 'context' in input ? input.context : input;
  await qi.sequelize.transaction(async (transaction) => {
    await qi.sequelize.query(`
      ALTER TABLE orders ADD COLUMN loyalty_user_coupon_id INTEGER
        REFERENCES user_coupons(id) ON DELETE RESTRICT;

      CREATE INDEX orders_loyalty_pending_idx ON orders (user_id, id)
        WHERE status = 'COMPLETED' AND loyalty_user_coupon_id IS NULL
          AND total_amount > 0;

      CREATE INDEX orders_loyalty_coupon_idx ON orders (loyalty_user_coupon_id)
        WHERE loyalty_user_coupon_id IS NOT NULL;

      CREATE INDEX user_coupons_owner_history_idx ON user_coupons (user_id, id DESC);
    `, { transaction });
  });
}

export async function down(input: MigrationInput): Promise<void> {
  const qi = 'context' in input ? input.context : input;
  await qi.sequelize.transaction(async (transaction) => {
    // Never discard reward history while issued coupons still exist.
    await qi.sequelize.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM orders WHERE loyalty_user_coupon_id IS NOT NULL) THEN
          RAISE EXCEPTION 'Cannot remove loyalty tracking after rewards have been issued';
        END IF;
      END $$;
      DROP INDEX user_coupons_owner_history_idx;
      DROP INDEX orders_loyalty_coupon_idx;
      DROP INDEX orders_loyalty_pending_idx;
      ALTER TABLE orders DROP COLUMN loyalty_user_coupon_id;
    `, { transaction });
  });
}
