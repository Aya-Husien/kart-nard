
import { DataTypes, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn(
      'subscriptions',
      'refund_status',
      {
        type: DataTypes.ENUM(
          'NOT_REQUIRED',
          'PENDING',
          'COMPLETED',
        ),
        allowNull: false,
        defaultValue: 'NOT_REQUIRED',
      },
      { transaction },
    );

    await queryInterface.addColumn(
      'subscriptions',
      'refund_amount',
      {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0,
      },
      { transaction },
    );

    await queryInterface.addColumn(
      'subscriptions',
      'refund_reason',
      {
        type: DataTypes.ENUM(
          'CUSTOMER_CANCELLATION',
          'ADMIN_CANCELLATION',
          'SELECTION_DEADLINE_EXPIRED',
        ),
        allowNull: true,
      },
      { transaction },
    );

    await queryInterface.addColumn(
      'subscriptions',
      'refunded_at',
      {
        type: DataTypes.DATE,
        allowNull: true,
      },
      { transaction },
    );

    // Refund amount cannot exceed the original package price.
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
       ADD CONSTRAINT "subscriptions_refund_amount_valid"
       CHECK (
         "refund_amount" >= 0
         AND "refund_amount" <= "package_price_snapshot"
       )`,
      { transaction },
    );

    // Keep refund state and financial data consistent.
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
       ADD CONSTRAINT "subscriptions_refund_state_valid"
       CHECK (
         (
           "refund_status" = 'NOT_REQUIRED'
           AND "refund_amount" = 0
           AND "refunded_at" IS NULL
         )
         OR
         (
           "refund_status" = 'PENDING'
           AND "refund_amount" > 0
           AND "refund_reason" IS NOT NULL
           AND "refunded_at" IS NULL
         )
         OR
         (
           "refund_status" = 'COMPLETED'
           AND "refund_amount" > 0
           AND "refund_reason" IS NOT NULL
           AND "refunded_at" IS NOT NULL
         )
       )`,
      { transaction },
    );

    // Efficient admin query for outstanding refunds.
    await queryInterface.sequelize.query(
      `CREATE INDEX "subscriptions_pending_refunds_idx"
       ON "subscriptions" ("created_at")
       WHERE "refund_status" = 'PENDING'`,
      { transaction },
    );
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS "subscriptions_pending_refunds_idx"`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions"
       DROP CONSTRAINT IF EXISTS "subscriptions_refund_state_valid",
       DROP CONSTRAINT IF EXISTS "subscriptions_refund_amount_valid"`,
      { transaction },
    );

    await queryInterface.removeColumn(
      'subscriptions',
      'refunded_at',
      { transaction },
    );

    await queryInterface.removeColumn(
      'subscriptions',
      'refund_reason',
      { transaction },
    );

    await queryInterface.removeColumn(
      'subscriptions',
      'refund_amount',
      { transaction },
    );

    await queryInterface.removeColumn(
      'subscriptions',
      'refund_status',
      { transaction },
    );

    await queryInterface.sequelize.query(
      `DROP TYPE IF EXISTS "enum_subscriptions_refund_reason"`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `DROP TYPE IF EXISTS "enum_subscriptions_refund_status"`,
      { transaction },
    );
  });
}
