import type { QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.query(
    `ALTER TYPE "enum_game_media_media_type" ADD VALUE IF NOT EXISTS 'PDF'`,
  );
}

export async function down(queryInterface: QueryInterface) {
 
}