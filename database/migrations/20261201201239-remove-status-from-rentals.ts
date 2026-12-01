import type { QueryInterface } from 'sequelize';

export async function up(context: QueryInterface) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `ALTER TABLE "rentals"
       DROP COLUMN "status"`,
      { transaction },
    );

    await context.sequelize.query(
      `DROP TYPE IF EXISTS "rental_status"`,
      { transaction },
    );
  });
}

export async function down({ context }: { context: QueryInterface }) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `CREATE TYPE "rental_status" AS ENUM (
        'RESERVED',
        'ACTIVE',
        'OVERDUE',
        'PENDING_INSPECTION',
        'RETURNED'
      )`,
      { transaction },
    );

    await context.sequelize.query(
      `ALTER TABLE "rentals"
       ADD COLUMN "status" "rental_status"
       NOT NULL DEFAULT 'RESERVED'`,
      { transaction },
    );
  });
}