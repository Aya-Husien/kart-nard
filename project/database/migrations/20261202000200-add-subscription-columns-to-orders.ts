import { DataTypes, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn(
      'orders',
      'subscription_id',
      {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'subscriptions', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      { transaction },
    );

    await queryInterface.addColumn(
      'orders',
      'week_number',
      {
        type: DataTypes.SMALLINT,
        allowNull: true,
      },
      { transaction },
    );

    await queryInterface.addColumn(
      'orders',
      'scheduled_delivery_at',
      {
        type: DataTypes.DATE,
        allowNull: true,
      },
      { transaction },
    );

    // Week number range validation: 1 to 4 when subscription_id is present
    await queryInterface.sequelize.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "orders_subscription_week_valid" CHECK (
         (subscription_id IS NULL AND week_number IS NULL) OR
         (subscription_id IS NOT NULL AND week_number >= 1 AND week_number <= 4)
       )`,
      { transaction },
    );

    // Partial unique index to prevent duplicate weekly orders for the same subscription and week number
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX "orders_subscription_week_uq" ON "orders" (subscription_id, week_number) WHERE subscription_id IS NOT NULL`,
      { transaction },
    );

    // Index for querying subscription orders efficiently
    await queryInterface.addIndex('orders', ['subscription_id', 'week_number'], {
      name: 'orders_subscription_week_idx',
      transaction,
    });
  });
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS "orders_subscription_week_uq"`,
      { transaction },
    );
    await queryInterface.removeConstraint('orders', 'orders_subscription_week_valid', { transaction });
    await queryInterface.removeColumn('orders', 'scheduled_delivery_at', { transaction });
    await queryInterface.removeColumn('orders', 'week_number', { transaction });
    await queryInterface.removeColumn('orders', 'subscription_id', { transaction });
  });
}
