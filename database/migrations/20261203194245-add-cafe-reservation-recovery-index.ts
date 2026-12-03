import type { QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.query(`
    CREATE INDEX cafe_reservations_recovery_idx
    ON cafe_game_reservations (ends_at, id)
    WHERE status = 'CONFIRMED';
  `);
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.query(`
    DROP INDEX IF EXISTS cafe_reservations_recovery_idx;
  `);
}