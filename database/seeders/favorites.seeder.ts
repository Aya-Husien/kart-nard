import { QueryTypes, type QueryInterface } from 'sequelize';

const CUSTOMER_EMAILS = ['omar.ali@example.com', 'khaled.saleh@example.com'];

export async function up({ context }: { context: QueryInterface }): Promise<void> {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query('SELECT pg_advisory_xact_lock(41862, 2)', { transaction });
    const users = await db.query<{ id: number }>(`
      SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id
      WHERE u.email IN (:emails) AND u.status='ACTIVE' AND r.name='CUSTOMER'
      ORDER BY u.id FOR SHARE OF u, r
    `, { replacements: { emails: CUSTOMER_EMAILS }, type: QueryTypes.SELECT, transaction });
    if (users.length !== CUSTOMER_EMAILS.length) throw new Error('Expected active Omar Ali and Khaled Saleh accounts. Run the customers seeder first.');
    const games = await db.query<{ id: number }>(`
      SELECT id FROM games WHERE status='ACTIVE' ORDER BY id LIMIT 2 FOR SHARE
    `, { type: QueryTypes.SELECT, transaction });
    if (games.length !== 2) throw new Error('At least two active games are required');
    const inserted = await db.query<{ user_id: number; game_id: number }>(`
      WITH added AS (
        INSERT INTO favorites (user_id, game_id)
        SELECT u.id, g.id FROM users u CROSS JOIN games g
        WHERE u.id IN (:users) AND g.id IN (:games)
        ON CONFLICT (user_id, game_id) DO NOTHING RETURNING user_id, game_id
      ) SELECT user_id, game_id FROM added
    `, { replacements: { users: users.map((user) => user.id), games: games.map((g) => g.id) }, type: QueryTypes.SELECT, transaction });
    console.log(`Favorite games: ${games.map((g) => g.id).join(', ')}; inserted ${inserted.length}, existing pairs preserved`);
  });
}
