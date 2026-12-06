import type { QueryInterface } from 'sequelize';

/** Stores the subscription's first scheduled delivery as the anchor for its four-week cycle. */
export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions" ADD COLUMN "first_delivery_at" TIMESTAMPTZ NULL`,
      { transaction },
    );
    await queryInterface.sequelize.query(
      `UPDATE "subscriptions" s
       SET "first_delivery_at" = GREATEST(COALESCE((
         SELECT o."scheduled_delivery_at"
         FROM "orders" o
         WHERE o."subscription_id" = s."id" AND o."week_number" = 1
         ORDER BY o."id" ASC LIMIT 1
       ), s."games_finalized_at" + INTERVAL '24 hours'), s."games_finalized_at" + INTERVAL '24 hours')
       WHERE s."status" IN ('ACTIVE', 'COMPLETED')`,
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
       ADD CONSTRAINT "subscriptions_first_delivery_window_check" CHECK (
         ("status" IN ('ACTIVE', 'COMPLETED') AND "first_delivery_at" IS NOT NULL
           AND "games_finalized_at" IS NOT NULL
           AND "first_delivery_at" >= "games_finalized_at" + INTERVAL '24 hours')
         OR ("status" = 'CANCELLED' AND (
           "first_delivery_at" IS NULL OR
           ("games_finalized_at" IS NOT NULL AND "first_delivery_at" >= "games_finalized_at" + INTERVAL '24 hours')
         ))
         OR ("status" NOT IN ('ACTIVE', 'COMPLETED', 'CANCELLED') AND "first_delivery_at" IS NULL)
       )`,
      { transaction },
    );
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions" DROP CONSTRAINT IF EXISTS "subscriptions_first_delivery_window_check"`,
      { transaction },
    );
    await queryInterface.removeColumn('subscriptions', 'first_delivery_at', { transaction });
  });
}
