import type { QueryInterface } from 'sequelize';

/**
 * Corrects the subscription actor/state model.
 *
 * The previous migration stored separate approval/cancellation actors and
 * incorrectly required approval metadata for REJECTED subscriptions.
 */
export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
         ADD COLUMN "handled_by" INTEGER NULL
         REFERENCES "users" ("id")
         ON UPDATE CASCADE
         ON DELETE RESTRICT`,
      { transaction },
    );

    // Preserve the actor associated with the latest human action.
    await queryInterface.sequelize.query(
      `UPDATE "subscriptions"
       SET "handled_by" = CASE
         WHEN "status" = 'CANCELLED'
           THEN COALESCE("cancelled_by", "admin_approved_by")
         WHEN "status" IN ('APPROVED', 'ACTIVE', 'COMPLETED', 'REJECTED', 'EXPIRED')
           THEN "admin_approved_by"
         ELSE NULL
       END`,
      { transaction },
    );

    // Drop the legacy state checks before normalizing rows: the old REJECTED
    // branch incorrectly requires approval timestamps and would reject this update.
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
         DROP CONSTRAINT IF EXISTS "subscriptions_state_machine_check",
         DROP CONSTRAINT IF EXISTS "subscriptions_delivery_window_check"`,
      { transaction },
    );

    // A rejection is made from PENDING; old constraints incorrectly forced
    // approval timestamps on rejected rows. Keep the rejecting actor above,
    // but clear those misleading approval/finalization timestamps.
    await queryInterface.sequelize.query(
      `UPDATE "subscriptions"
       SET "admin_approved_at" = NULL,
           "selection_deadline_at" = NULL,
           "games_finalized_at" = NULL
       WHERE "status" = 'REJECTED'`,
      { transaction },
    );

    // Normalize legacy cancelled rows to one of the supported origins:
    // cancellation from PENDING, or cancellation after approval.
    await queryInterface.sequelize.query(
      `UPDATE "subscriptions"
       SET "admin_approved_at" = NULL,
           "selection_deadline_at" = NULL,
           "games_finalized_at" = NULL
       WHERE "status" = 'CANCELLED'
         AND ("admin_approved_at" IS NULL OR "selection_deadline_at" IS NULL)`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
         DROP COLUMN "admin_approved_by",
         DROP COLUMN "cancelled_by",
         DROP COLUMN "first_delivery_at",
         DROP COLUMN "admin_rejection_reason"`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
       ADD CONSTRAINT "subscriptions_state_machine_check" CHECK (
         (
           "status" = 'PENDING'
           AND "handled_by" IS NULL
           AND "admin_approved_at" IS NULL
           AND "selection_deadline_at" IS NULL
           AND "games_finalized_at" IS NULL
           AND "cancelled_at" IS NULL
         )
         OR (
           "status" = 'APPROVED'
           AND "handled_by" IS NOT NULL
           AND "admin_approved_at" IS NOT NULL
           AND "selection_deadline_at" > "admin_approved_at"
           AND "games_finalized_at" IS NULL
           AND "cancelled_at" IS NULL
         )
         OR (
           "status" IN ('ACTIVE', 'COMPLETED')
           AND "handled_by" IS NOT NULL
           AND "admin_approved_at" IS NOT NULL
           AND "selection_deadline_at" > "admin_approved_at"
           AND "games_finalized_at" IS NOT NULL
           AND "games_finalized_at" <= "selection_deadline_at"
           AND "cancelled_at" IS NULL
         )
         OR (
           "status" = 'REJECTED'
           AND "handled_by" IS NOT NULL
           AND "admin_approved_at" IS NULL
           AND "selection_deadline_at" IS NULL
           AND "games_finalized_at" IS NULL
           AND "cancelled_at" IS NULL
         )
         OR (
           "status" = 'CANCELLED'
           AND "handled_by" IS NOT NULL
           AND "cancelled_at" IS NOT NULL
           AND (
             (
               "admin_approved_at" IS NULL
               AND "selection_deadline_at" IS NULL
               AND "games_finalized_at" IS NULL
             )
             OR (
               "admin_approved_at" IS NOT NULL
               AND "selection_deadline_at" > "admin_approved_at"
               AND (
                 "games_finalized_at" IS NULL
                 OR "games_finalized_at" <= "selection_deadline_at"
               )
             )
           )
         )
         OR (
           "status" = 'EXPIRED'
           AND "handled_by" IS NOT NULL
           AND "admin_approved_at" IS NOT NULL
           AND "selection_deadline_at" > "admin_approved_at"
           AND "games_finalized_at" IS NULL
           AND "cancelled_at" IS NULL
         )
       )`,
      { transaction },
    );
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
         DROP CONSTRAINT IF EXISTS "subscriptions_state_machine_check"`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
         ADD COLUMN "admin_approved_by" INTEGER NULL
           REFERENCES "users" ("id") ON UPDATE CASCADE ON DELETE RESTRICT,
         ADD COLUMN "cancelled_by" INTEGER NULL
           REFERENCES "users" ("id") ON UPDATE CASCADE ON DELETE RESTRICT,
         ADD COLUMN "first_delivery_at" TIMESTAMPTZ NULL,
         ADD COLUMN "admin_rejection_reason" TEXT NULL`,
      { transaction },
    );

    // Reconstruct the old actor columns from the single retained actor.
    // The original approver cannot be distinguished from the cancelling
    // admin after the new model intentionally stores only the latest actor.
    await queryInterface.sequelize.query(
      `UPDATE "subscriptions" s
       SET
         "admin_approved_by" = CASE
           WHEN s."status" IN ('APPROVED', 'ACTIVE', 'COMPLETED', 'EXPIRED', 'REJECTED')
             OR (s."status" = 'CANCELLED' AND s."admin_approved_at" IS NOT NULL)
           THEN s."handled_by"
           ELSE NULL
         END,
         "cancelled_by" = CASE
           WHEN s."status" = 'CANCELLED' THEN s."handled_by"
           ELSE NULL
         END,
         "first_delivery_at" = COALESCE(
           (
             SELECT o."scheduled_delivery_at"
             FROM "orders" o
             WHERE o."subscription_id" = s."id" AND o."week_number" = 1
             LIMIT 1
           ),
           CASE
             WHEN s."status" IN ('ACTIVE', 'COMPLETED')
               THEN s."games_finalized_at" + INTERVAL '24 hours'
             ELSE NULL
           END
         ),
         "admin_rejection_reason" = CASE
           WHEN s."status" = 'REJECTED' THEN 'Restored during migration rollback'
           ELSE NULL
         END`,
      { transaction },
    );

    // The previous schema required these values for REJECTED even though
    // rejection did not represent approval. Recreate valid legacy-shaped data.
    await queryInterface.sequelize.query(
      `UPDATE "subscriptions"
       SET "admin_approved_at" = COALESCE("admin_approved_at", "updated_at"),
           "selection_deadline_at" = COALESCE(
             "selection_deadline_at",
             "updated_at" + INTERVAL '24 hours'
           )
       WHERE "status" = 'REJECTED'`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
         ADD CONSTRAINT "subscriptions_state_machine_check" CHECK (
           ("status" = 'PENDING' AND "admin_approved_by" IS NULL AND "admin_approved_at" IS NULL AND "selection_deadline_at" IS NULL AND "games_finalized_at" IS NULL AND "first_delivery_at" IS NULL AND "cancelled_by" IS NULL AND "cancelled_at" IS NULL AND "admin_rejection_reason" IS NULL)
           OR ("status" = 'APPROVED' AND "admin_approved_by" IS NOT NULL AND "admin_approved_at" IS NOT NULL AND "selection_deadline_at" IS NOT NULL AND "games_finalized_at" IS NULL AND "first_delivery_at" IS NULL AND "cancelled_by" IS NULL AND "cancelled_at" IS NULL AND "admin_rejection_reason" IS NULL)
           OR ("status" = 'ACTIVE' AND "admin_approved_by" IS NOT NULL AND "admin_approved_at" IS NOT NULL AND "selection_deadline_at" IS NOT NULL AND "games_finalized_at" IS NOT NULL AND "first_delivery_at" IS NOT NULL AND "cancelled_by" IS NULL AND "cancelled_at" IS NULL AND "admin_rejection_reason" IS NULL)
           OR ("status" = 'COMPLETED' AND "admin_approved_by" IS NOT NULL AND "admin_approved_at" IS NOT NULL AND "selection_deadline_at" IS NOT NULL AND "games_finalized_at" IS NOT NULL AND "first_delivery_at" IS NOT NULL AND "cancelled_by" IS NULL AND "cancelled_at" IS NULL AND "admin_rejection_reason" IS NULL)
           OR ("status" = 'REJECTED' AND "admin_approved_by" IS NOT NULL AND "admin_approved_at" IS NOT NULL AND "selection_deadline_at" IS NOT NULL AND "admin_rejection_reason" IS NOT NULL AND btrim("admin_rejection_reason") <> '')
           OR ("status" = 'CANCELLED' AND "cancelled_by" IS NOT NULL AND "cancelled_at" IS NOT NULL)
           OR ("status" = 'EXPIRED' AND "admin_approved_by" IS NOT NULL AND "admin_approved_at" IS NOT NULL AND "selection_deadline_at" IS NOT NULL AND "games_finalized_at" IS NULL)
         )`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
       ADD CONSTRAINT "subscriptions_delivery_window_check" CHECK (
         "first_delivery_at" IS NULL
         OR "games_finalized_at" IS NULL
         OR "first_delivery_at" >= "games_finalized_at" + INTERVAL '24 hours'
       )`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions" DROP COLUMN "handled_by"`,
      { transaction },
    );
  });
}
