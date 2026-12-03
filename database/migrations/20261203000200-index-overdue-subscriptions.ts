import type { QueryInterface } from 'sequelize';

/** Supports the minute-based selection-deadline expiration worker. */
export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.query(
    `CREATE INDEX IF NOT EXISTS "subscriptions_approved_deadline_idx"
     ON "subscriptions" ("selection_deadline_at", "id")
     WHERE "status" = 'APPROVED'`,
  );
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.query(
    `DROP INDEX IF EXISTS "subscriptions_approved_deadline_idx"`,
  );
}
