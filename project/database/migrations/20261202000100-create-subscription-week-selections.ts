import { DataTypes, literal, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.createTable(
      'subscription_week_selections',
      {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        subscription_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'subscriptions', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        week_number: {
          type: DataTypes.SMALLINT,
          allowNull: false,
        },
        game_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'games', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        quantity: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 1,
        },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: literal('CURRENT_TIMESTAMP') },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: literal('CURRENT_TIMESTAMP') },
      },
      { transaction },
    );

    // Week number validation: 1 to 4
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscription_week_selections" ADD CONSTRAINT "subscription_week_selections_week_valid" CHECK (week_number >= 1 AND week_number <= 4)`,
      { transaction },
    );

    // Quantity validation: must be positive
    await queryInterface.sequelize.query(
      `ALTER TABLE "subscription_week_selections" ADD CONSTRAINT "subscription_week_selections_quantity_valid" CHECK (quantity > 0)`,
      { transaction },
    );

    // Unique index: prevent duplicate game selections for the same subscription and week
    await queryInterface.addIndex(
      'subscription_week_selections',
      ['subscription_id', 'week_number', 'game_id'],
      { name: 'subscription_week_selections_sub_week_game_uq', unique: true, transaction },
    );

    // Query indexes for listing selections by subscription and week
    await queryInterface.addIndex(
      'subscription_week_selections',
      ['subscription_id', 'week_number'],
      { name: 'subscription_week_selections_sub_week_idx', transaction },
    );
  });
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable('subscription_week_selections', { transaction });
  });
}
