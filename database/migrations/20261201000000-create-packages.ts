import { DataTypes, literal, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.createTable(
      'packages',
      {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        name: { type: DataTypes.STRING(100), allowNull: false },
        kind: { type: DataTypes.ENUM('B2C', 'B2B'), allowNull: false },
        games_per_week: { type: DataTypes.INTEGER, allowNull: false },
        // Upper bound of tier-C games in one weekly set. A/B games are always allowed.
        max_c_games: { type: DataTypes.INTEGER, allowNull: false },
        monthly_price: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
        status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: literal('CURRENT_TIMESTAMP') },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: literal('CURRENT_TIMESTAMP') },
      },
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "packages" ADD CONSTRAINT "packages_games_per_week_valid" CHECK (games_per_week > 0)`,
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "packages" ADD CONSTRAINT "packages_max_c_valid" CHECK (max_c_games >= 0 AND max_c_games <= games_per_week)`,
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "packages" ADD CONSTRAINT "packages_price_valid" CHECK (monthly_price >= 0)`,
      { transaction },
    );
    await queryInterface.addIndex('packages', ['name'], { name: 'packages_name_uq', unique: true, transaction });
  });
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable('packages', { transaction });
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_packages_kind"', { transaction });
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_packages_status"', { transaction });
  });
}
