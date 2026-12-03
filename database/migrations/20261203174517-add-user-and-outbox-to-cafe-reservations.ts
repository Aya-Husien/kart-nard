
import { DataTypes, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn(
      'cafe_game_reservations',
      'user_id',
      {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      { transaction },
    );

    await queryInterface.addColumn(
      'cafe_game_reservations',
      'cancelled_at',
      {
        type: DataTypes.DATE,
        allowNull: true,
      },
      { transaction },
    );

    await queryInterface.addColumn(
      'cafe_game_reservations',
      'cancelled_by',
      {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      { transaction },
    );

    await queryInterface.addColumn(
      'cafe_game_reservations',
      'cancellation_actor_type',
      {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE cafe_game_reservations
       ADD CONSTRAINT cafe_reservations_actor_type_check
       CHECK (
         cancellation_actor_type IS NULL
         OR cancellation_actor_type IN ('USER', 'ADMIN')
       ),
       ADD CONSTRAINT cafe_reservations_cancellation_consistency_check
       CHECK (
         (status = 'CANCELLED'
           AND cancelled_at IS NOT NULL
           AND cancelled_by IS NOT NULL
           AND cancellation_actor_type IS NOT NULL)
         OR
         (status <> 'CANCELLED'
           AND cancelled_at IS NULL
           AND cancelled_by IS NULL
           AND cancellation_actor_type IS NULL)
       )`,
      { transaction },
    );

    await queryInterface.addIndex(
      'cafe_game_reservations',
      ['user_id', 'starts_at'],
      {
        name: 'cafe_reservations_user_start_idx',
        transaction,
      },
    );

    await queryInterface.createTable(
      'outbox_events',
      {
        id: {
          type: DataTypes.BIGINT,
          primaryKey: true,
          autoIncrement: true,
          allowNull: false,
        },
        event_type: {
          type: DataTypes.STRING(100),
          allowNull: false,
        },
        aggregate_type: {
          type: DataTypes.STRING(100),
          allowNull: false,
        },
        aggregate_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
        },
        payload: {
          type: DataTypes.JSONB,
          allowNull: false,
        },
        available_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: queryInterface.sequelize.literal('NOW()'),
        },
        published_at: {
          type: DataTypes.DATE,
          allowNull: true,
        },
        attempts: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
        locked_at: {
          type: DataTypes.DATE,
          allowNull: true,
        },
        last_error: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
        created_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: queryInterface.sequelize.literal('NOW()'),
        },
        updated_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: queryInterface.sequelize.literal('NOW()'),
        },
      },
      { transaction },
    );

    await queryInterface.addIndex(
      'outbox_events',
      ['published_at', 'available_at', 'id'],
      {
        name: 'outbox_events_pending_idx',
        where: { published_at: null },
        transaction,
      },
    );

    await queryInterface.addIndex(
      'outbox_events',
      ['aggregate_type', 'aggregate_id', 'event_type'],
      {
        name: 'outbox_events_aggregate_idx',
        transaction,
      },
    );
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable('outbox_events', { transaction });

    await queryInterface.sequelize.query(
      `ALTER TABLE cafe_game_reservations
       DROP CONSTRAINT IF EXISTS cafe_reservations_cancellation_consistency_check,
       DROP CONSTRAINT IF EXISTS cafe_reservations_actor_type_check`,
      { transaction },
    );

    await queryInterface.removeIndex(
      'cafe_game_reservations',
      'cafe_reservations_user_start_idx',
      { transaction },
    );

    await queryInterface.removeColumn(
      'cafe_game_reservations',
      'cancellation_actor_type',
      { transaction },
    );

    await queryInterface.removeColumn(
      'cafe_game_reservations',
      'cancelled_by',
      { transaction },
    );

    await queryInterface.removeColumn(
      'cafe_game_reservations',
      'cancelled_at',
      { transaction },
    );

    await queryInterface.removeColumn(
      'cafe_game_reservations',
      'user_id',
      { transaction },
    );
  });
}
