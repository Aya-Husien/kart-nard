import type { QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "orders"
         DROP CONSTRAINT IF EXISTS "orders_subscription_week_valid"`,
      { transaction },
    );

    // A regular order has no subscription schedule. A subscription order
    // must identify exactly one of the four weekly deliveries.
    await queryInterface.sequelize.query(
      `ALTER TABLE "orders"
       ADD CONSTRAINT "orders_subscription_week_valid" CHECK (
         (
           "subscription_id" IS NULL
           AND "week_number" IS NULL
           AND "scheduled_delivery_at" IS NULL
         )
         OR (
           "subscription_id" IS NOT NULL
           AND "week_number" IS NOT NULL
           AND "week_number" BETWEEN 1 AND 4
           AND "scheduled_delivery_at" IS NOT NULL
         )
       )`,
      { transaction },
    );

    // Both indexes below are covered by the leftmost prefixes of their
    // corresponding unique indexes.
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS "orders_subscription_week_idx"`,
      { transaction },
    );
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS "subscription_week_selections_sub_week_idx"`,
      { transaction },
    );
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "orders"
         DROP CONSTRAINT IF EXISTS "orders_subscription_week_valid"`,
      { transaction },
    );

    // Restore the previous, weaker check for rollback compatibility.
    await queryInterface.sequelize.query(
      `ALTER TABLE "orders"
       ADD CONSTRAINT "orders_subscription_week_valid" CHECK (
         ("subscription_id" IS NULL AND "week_number" IS NULL)
         OR (
           "subscription_id" IS NOT NULL
           AND "week_number" >= 1
           AND "week_number" <= 4
         )
       )`,
      { transaction },
    );

    await queryInterface.addIndex('orders', ['subscription_id', 'week_number'], {
      name: 'orders_subscription_week_idx',
      transaction,
    });
    await queryInterface.addIndex(
      'subscription_week_selections',
      ['subscription_id', 'week_number'],
      {
        name: 'subscription_week_selections_sub_week_idx',
        transaction,
      },
    );
  });
}
