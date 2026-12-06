import { DataTypes, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      'CREATE EXTENSION IF NOT EXISTS btree_gist',
      { transaction },
    );

    await queryInterface.createTable(
      'cafe_booking_slots',
      {
        id: {
          type: DataTypes.INTEGER,
          primaryKey: true,
          autoIncrement: true,
          allowNull: false,
        },
        cafe_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'cafes', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        start_time: { type: DataTypes.TIME, allowNull: false },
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

    await queryInterface.addConstraint('cafe_booking_slots', {
      fields: ['cafe_id', 'start_time'],
      type: 'unique',
      name: 'cafe_booking_slots_cafe_start_time_uq',
      transaction,
    });

    await queryInterface.addIndex('cafe_booking_slots', ['cafe_id'], {
      name: 'cafe_booking_slots_cafe_id_idx',
      transaction,
    });

    await queryInterface.sequelize.query(
      `CREATE TYPE "enum_cafe_game_reservations_status"
       AS ENUM ('CONFIRMED', 'CANCELLED', 'COMPLETED')`,
      { transaction },
    );

    await queryInterface.createTable(
      'cafe_game_reservations',
      {
        id: {
          type: DataTypes.INTEGER,
          primaryKey: true,
          autoIncrement: true,
          allowNull: false,
        },
        cafe_game_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'cafe_games', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        customer_name: { type: DataTypes.STRING(150), allowNull: false },
        customer_phone: { type: DataTypes.STRING(32), allowNull: false },
        players_count: { type: DataTypes.INTEGER, allowNull: false },
        starts_at: { type: DataTypes.DATE, allowNull: false },
        ends_at: { type: DataTypes.DATE, allowNull: false },
        status: {
          type: '"enum_cafe_game_reservations_status"',
          allowNull: false,
          defaultValue: 'CONFIRMED',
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

    await queryInterface.sequelize.query(
      `ALTER TABLE cafe_game_reservations
         ADD CONSTRAINT cafe_game_reservations_players_positive
           CHECK (players_count > 0),
         ADD CONSTRAINT cafe_game_reservations_period_valid
           CHECK (ends_at > starts_at)`,
      { transaction },
    );

    await queryInterface.addIndex('cafe_game_reservations', ['cafe_game_id', 'starts_at'], {
      name: 'cafe_game_reservations_game_start_idx',
      transaction,
    });

    // Database-level protection against overlapping confirmed bookings.
    // [start, end) permits a new reservation to start exactly when the previous one ends.
    await queryInterface.sequelize.query(
      `ALTER TABLE cafe_game_reservations
       ADD CONSTRAINT cafe_game_reservations_no_confirmed_overlap
       EXCLUDE USING gist (
         cafe_game_id WITH =,
         tstzrange(starts_at, ends_at, '[)') WITH &&
       )
       WHERE (status = 'CONFIRMED')`,
      { transaction },
    );
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable('cafe_game_reservations', { transaction });
    await queryInterface.dropTable('cafe_booking_slots', { transaction });
    await queryInterface.sequelize.query(
      'DROP TYPE IF EXISTS "enum_cafe_game_reservations_status"',
      { transaction },
    );
    // btree_gist is intentionally not dropped: other application features may use it.
  });
}
