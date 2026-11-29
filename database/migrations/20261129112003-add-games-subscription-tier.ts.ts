// migrations/20261129000000-add-games-subscription-tier.ts
import { DataTypes, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn(
      'games',
      'subscription_tier',
      {
        type: DataTypes.ENUM('A', 'B', 'C'),
        allowNull: false,
        defaultValue: 'C',
      },
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "games" ALTER COLUMN "subscription_tier" DROP DEFAULT`,
      { transaction },
    );
  });
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.removeColumn('games', 'subscription_tier', { transaction });
    await queryInterface.sequelize.query(
      `DROP TYPE IF EXISTS "enum_games_subscription_tier"`,
      { transaction },
    );
  });
}