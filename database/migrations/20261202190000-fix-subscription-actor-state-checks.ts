import type { QueryInterface } from 'sequelize';

/**
 * `handled_by` records an admin action only. Customer cancellations and
 * automatic expiry must therefore be allowed to leave it NULL.
 */
export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
       DROP CONSTRAINT IF EXISTS "subscriptions_state_machine_check",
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
           AND "cancelled_at" IS NOT NULL
           AND (
             (
               "handled_by" IS NULL
               AND (
                 "refund_reason" IS NULL
                 OR "refund_reason" = 'CUSTOMER_CANCELLATION'
               )
               AND (
                 "admin_approved_at" IS NULL
                 OR (
                   "selection_deadline_at" > "admin_approved_at"
                   AND (
                     "games_finalized_at" IS NULL
                     OR "games_finalized_at" <= "selection_deadline_at"
                   )
                 )
               )
             )
             OR (
               "handled_by" IS NOT NULL
               AND (
                 "refund_reason" IS NULL
                 OR "refund_reason" = 'ADMIN_CANCELLATION'
               )
               AND (
                 ("admin_approved_at" IS NULL AND "selection_deadline_at" IS NULL)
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
           )
         )
         OR (
           "status" = 'EXPIRED'
           AND "admin_approved_at" IS NOT NULL
           AND "selection_deadline_at" > "admin_approved_at"
           AND "games_finalized_at" IS NULL
           AND "cancelled_at" IS NULL
           AND (
             "refund_reason" IS NULL
             OR (
               "handled_by" IS NULL
               AND "refund_reason" = 'SELECTION_DEADLINE_EXPIRED'
             )
           )
         )
       )`,
      { transaction },
    );
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    // The previous constraint cannot represent customer cancellations or
    // system expiry because it requires handled_by for both states.
    const result = await queryInterface.sequelize.query(
      `SELECT COUNT(*)::int AS count
       FROM "subscriptions"
       WHERE ("status" = 'CANCELLED' AND "handled_by" IS NULL)
          OR ("status" = 'EXPIRED' AND "handled_by" IS NULL)`,
      { transaction },
    );
    const rows = result[0] as Array<{ count: number }>;
    if ((rows[0]?.count ?? 0) > 0) {
      throw new Error(
        'Cannot revert subscription actor checks while customer cancellations or system expirations exist.',
      );
    }

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
       DROP CONSTRAINT IF EXISTS "subscriptions_state_machine_check",
       ADD CONSTRAINT "subscriptions_state_machine_check" CHECK (
         (
           "status" = 'PENDING' AND "handled_by" IS NULL
           AND "admin_approved_at" IS NULL AND "selection_deadline_at" IS NULL
           AND "games_finalized_at" IS NULL AND "cancelled_at" IS NULL
         )
         OR (
           "status" = 'APPROVED' AND "handled_by" IS NOT NULL
           AND "admin_approved_at" IS NOT NULL
           AND "selection_deadline_at" > "admin_approved_at"
           AND "games_finalized_at" IS NULL AND "cancelled_at" IS NULL
         )
         OR (
           "status" IN ('ACTIVE', 'COMPLETED') AND "handled_by" IS NOT NULL
           AND "admin_approved_at" IS NOT NULL
           AND "selection_deadline_at" > "admin_approved_at"
           AND "games_finalized_at" IS NOT NULL
           AND "games_finalized_at" <= "selection_deadline_at"
           AND "cancelled_at" IS NULL
         )
         OR (
           "status" = 'REJECTED' AND "handled_by" IS NOT NULL
           AND "admin_approved_at" IS NULL AND "selection_deadline_at" IS NULL
           AND "games_finalized_at" IS NULL AND "cancelled_at" IS NULL
         )
         OR (
           "status" = 'CANCELLED' AND "handled_by" IS NOT NULL
           AND "cancelled_at" IS NOT NULL
           AND (
             ("admin_approved_at" IS NULL AND "selection_deadline_at" IS NULL AND "games_finalized_at" IS NULL)
             OR (
               "admin_approved_at" IS NOT NULL
               AND "selection_deadline_at" > "admin_approved_at"
               AND ("games_finalized_at" IS NULL OR "games_finalized_at" <= "selection_deadline_at")
             )
           )
         )
         OR (
           "status" = 'EXPIRED' AND "handled_by" IS NOT NULL
           AND "admin_approved_at" IS NOT NULL
           AND "selection_deadline_at" > "admin_approved_at"
           AND "games_finalized_at" IS NULL AND "cancelled_at" IS NULL
         )
       )`,
      { transaction },
    );
  });
}
