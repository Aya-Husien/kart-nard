import type { QueryInterface } from 'sequelize';

interface SeederContext {
  context: QueryInterface;
}

// monthly_price values are PLACEHOLDERS: edit them before seeding a real environment.
export const PACKAGE_SEED = [
  { name: 'على قدنا', kind: 'B2C', games_per_week: 1, max_c_games: 0, monthly_price: '20.00' },
  { name: 'مولعينا', kind: 'B2C', games_per_week: 2, max_c_games: 1, monthly_price: '35.00' },
  { name: 'عطيها', kind: 'B2C', games_per_week: 4, max_c_games: 2, monthly_price: '60.00' },
  { name: 'pro', kind: 'B2B', games_per_week: 5, max_c_games: 3, monthly_price: '120.00' },
  { name: 'max', kind: 'B2B', games_per_week: 9, max_c_games: 9, monthly_price: '200.00' },
] as const;

export async function up({ context }: SeederContext) {
  await context.sequelize.transaction(async (transaction) => {
    for (const p of PACKAGE_SEED) {
      // DO NOTHING: re-running never overwrites a price the admin has changed.
      await context.sequelize.query(
        `INSERT INTO packages (name, kind, games_per_week, max_c_games, monthly_price)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (name) DO NOTHING`,
        { bind: [p.name, p.kind, p.games_per_week, p.max_c_games, p.monthly_price], transaction },
      );
    }
  });
}

export async function down({ context }: SeederContext) {
  await context.sequelize.query('DELETE FROM packages WHERE name = ANY($1::text[])', {
    bind: [PACKAGE_SEED.map((p) => p.name)],
  });
}