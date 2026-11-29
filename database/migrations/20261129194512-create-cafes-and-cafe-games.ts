import { DataTypes, QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.createTable(
      'cafes',
      {
        id: {
          type: DataTypes.INTEGER,
          primaryKey: true,
          autoIncrement: true,
          allowNull: false,
        },
        name: { type: DataTypes.STRING(150), allowNull: false },
        description: { type: DataTypes.TEXT, allowNull: true },
        // Local wall-clock time, same hours every day. Overnight (closes < opens) is allowed.
        opens_at: { type: DataTypes.TIME, allowNull: false },
        closes_at: { type: DataTypes.TIME, allowNull: false },
        address: { type: DataTypes.TEXT, allowNull: false },
        phone: { type: DataTypes.STRING(32), allowNull: false },
        status: {
          type: DataTypes.ENUM('ACTIVE', 'INACTIVE'),
          allowNull: false,
          defaultValue: 'ACTIVE',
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
      `ALTER TABLE cafes ADD CONSTRAINT cafes_hours_differ CHECK (opens_at <> closes_at)`,
      { transaction },
    );

    await queryInterface.createTable(
      'cafe_games',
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
          onDelete: 'CASCADE',
        },
        game_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'games', key: 'id' },
          onDelete: 'RESTRICT',
        },
      },
      { transaction },
    );

    await queryInterface.addConstraint('cafe_games', {
      fields: ['cafe_id', 'game_id'],
      type: 'unique',
      name: 'cafe_games_cafe_id_game_id_key',
      transaction,
    });

    // The unique above covers lookups by cafe_id; this one covers "cafes that have game X".
    await queryInterface.addIndex('cafe_games', ['game_id'], {
      name: 'cafe_games_game_id_idx',
      transaction,
    });
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable('cafe_games', { transaction });
    await queryInterface.dropTable('cafes', { transaction });
    await queryInterface.sequelize.query(
      `DROP TYPE IF EXISTS "enum_cafes_status"`,
      { transaction },
    );
  });
}
