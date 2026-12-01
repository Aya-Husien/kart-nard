
import type { QueryInterface } from 'sequelize';

export async function up(context: QueryInterface) {
  await context.sequelize.transaction(async (transaction) => {
    // Create PostgreSQL enum type.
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

    // Add status column to rentals.
    await context.sequelize.query(
      `ALTER TABLE "rentals"
       ADD COLUMN "status" "rental_status"
       NOT NULL DEFAULT 'RESERVED'`,
      { transaction },
    );
  });
}

export async function down(context: QueryInterface) {
  await context.sequelize.transaction(async (transaction) => {
    // Drop the column first because it depends on the enum type.
    await context.sequelize.query(
      `ALTER TABLE "rentals" DROP COLUMN "status"`,
      { transaction },
    );

    await context.sequelize.query(
      `DROP TYPE "rental_status"`,
      { transaction },
    );
  });
}
