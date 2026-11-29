import { type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      'DROP TYPE IF EXISTS "enum_games_age_group"',
      { transaction },
    );
  });
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `CREATE TYPE "enum_games_age_group" AS ENUM ('CHILD', 'YOUNG')`,
      { transaction },
    );
  });
}