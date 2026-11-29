
import { type QueryInterface, QueryTypes } from 'sequelize';

const SEED_CREATED_AT = new Date('2026-10-01T12:00:00.000Z');

const reviewSeeds = [
  { game: 'Monopoly', ratings: [5, 5, 4, 5, 4, 5, 5] },
  { game: 'Catan', ratings: [5, 4, 5, 4, 5, 4] },
  { game: 'Risk', ratings: [3, 4, 3, 2, 4] },
  { game: 'Ticket to Ride', ratings: [5, 5, 5, 4, 5, 5] },
  { game: 'UNO', ratings: [4, 5, 4, 4, 5, 4, 3, 5] },
  { game: 'Exploding Kittens', ratings: [5, 5, 4, 5, 4] },
  { game: 'Jenga', ratings: [4, 4, 5, 3] },
  { game: 'Twister', ratings: [3, 4, 3, 4] },
  { game: 'Rubik Cube', ratings: [4, 5, 4, 5, 3] },
  { game: 'Sudoku Challenge', ratings: [2, 3, 4, 3] },
  { game: 'Mastermind', ratings: [4, 3, 4, 4, 5] },
  { game: 'Rush Hour', ratings: [2, 2, 3, 3] },
  { game: 'Guess Who?', ratings: [5, 4, 5, 5, 4] },
  { game: 'Connect 4', ratings: [4, 4, 5, 4, 5] },
  { game: 'Memory Cards', ratings: [3, 4, 4, 5] },
  { game: 'Ludo', ratings: [5, 5, 4, 5, 5] },
  { game: 'Chess', ratings: [5, 5, 4, 5, 4, 5, 5, 4] },
  { game: 'Backgammon', ratings: [4, 3, 4, 4, 5] },
  { game: 'Dominoes', ratings: [4, 4, 3, 5] },
  { game: 'Playing Cards', ratings: [3, 4, 3, 4] },
  { game: 'Dixit', ratings: [5, 5, 5, 4, 5, 5, 5] },
  { game: 'Sequence', ratings: [4, 5, 4, 4] },
  { game: 'The Game of Life', ratings: [2, 3, 3, 4] },
  { game: 'Scrabble', ratings: [5, 4, 5, 4, 5] },
  { game: 'Trivial Pursuit', ratings: [3, 4, 2, 3] },
  { game: 'Taboo', ratings: [5, 5, 4, 5, 5, 4] },
  { game: 'Pandemic', ratings: [5, 5, 4, 5, 5, 4, 5] },
  { game: 'Forbidden Island', ratings: [4, 4, 5, 4] },
  { game: 'The Mind', ratings: [5, 4, 5, 5, 4] },
  { game: 'Codenames', ratings: [5, 5, 4, 5, 4, 5] },
];

const commentsByRating: Record<number, string[]> = {
  1: [
    'التجربة لم تكن جيدة، ولم أستمتع باللعبة كثيراً.',
    'قواعد اللعبة كانت مربكة ولم تكن ممتعة بالنسبة لي.',
  ],
  2: [
    'اللعبة مقبولة لكنها لم تكن بالمستوى المتوقع.',
    'احتجنا وقتاً طويلاً لفهم طريقة اللعب.',
    'لم تكن مناسبة لجلسة اللعب الجماعية.',
  ],
  3: [
    'اللعبة جيدة بشكل عام، لكن يوجد مجال للتحسين.',
    'تجربة متوسطة، قد ألعبها مرة أخرى.',
    'ممتعة لفترة قصيرة لكنها أصبحت مكررة.',
  ],
  4: [
    'لعبة جميلة واستمتعنا بها كثيراً.',
    'جودة جيدة وتجربة ممتعة مع الأصدقاء.',
    'القواعد واضحة واللعب ممتع.',
    'أنصح بتجربتها، قضينا وقتاً جميلاً.',
  ],
  5: [
    'من أفضل الألعاب التي جربتها، ممتعة جداً!',
    'تجربة رائعة وسنكرر اللعب بها بالتأكيد.',
    'ممتازة لجلسات العائلة والأصدقاء.',
    'جودة ممتازة وتستحق التقييم الكامل.',
    'اللعبة ممتعة جداً ولم نشعر بالوقت أثناء اللعب.',
  ],
};

export async function up({
  context,
}: {
  context: QueryInterface;
}) {
  await context.sequelize.transaction(async (transaction) => {
    // جلب المستخدمين الموجودين فعلياً
    const users = await context.sequelize.query<{
      id: number;
    }>(
      'SELECT id FROM users ORDER BY id ASC LIMIT 8',
      {
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    if (users.length < 4) {
      throw new Error(
        'Reviews seeder requires at least 4 existing users.',
      );
    }

    const userIds = users.map((user) => user.id);

    const gameNames = reviewSeeds.map((seed) => seed.game);

    // جلب الألعاب التي أنشأناها في Games Seeder
    const games = await context.sequelize.query<{
      id: number;
      name: string;
    }>(
      `SELECT id, name
         FROM games
        WHERE name IN (:names)`,
      {
        replacements: { names: gameNames },
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    const gameIds = new Map(
      games.map((game) => [game.name, game.id]),
    );

    const missingGames = gameNames.filter(
      (name) => !gameIds.has(name),
    );

    if (missingGames.length > 0) {
      throw new Error(
        `Missing games: ${missingGames.join(', ')}. Run games seeder first.`,
      );
    }

    const ids = [...gameIds.values()];

    // منع تكرار تقييم المستخدم نفسه للعبة نفسها عند إعادة التشغيل
    const existingReviews = await context.sequelize.query<{
      game_id: number;
      user_id: number;
    }>(
      `SELECT game_id, user_id
         FROM reviews
        WHERE game_id IN (:gameIds)`,
      {
        replacements: { gameIds: ids },
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    const existingPairs = new Set(
      existingReviews.map(
        (review) => `${review.game_id}:${review.user_id}`,
      ),
    );

    const rows: {
      game_id: number;
      user_id: number;
      rating: number;
      comment: string;
      created_at: Date;
    }[] = [];

    for (const [gameIndex, seed] of reviewSeeds.entries()) {
      const gameId = gameIds.get(seed.game)!;

      // إذا كان عدد المستخدمين أقل من 8 نستخدم المتاح،
      // مع ضمان أن المستخدم لا يكرر تقييم اللعبة نفسها.
      const ratings = seed.ratings.slice(0, userIds.length);

      for (const [reviewIndex, rating] of ratings.entries()) {
        const userId =
          userIds[(gameIndex + reviewIndex) % userIds.length];

        const pairKey = `${gameId}:${userId}`;

        if (existingPairs.has(pairKey)) {
          continue;
        }

        const comments = commentsByRating[rating];

        const comment =
          comments[(gameIndex + reviewIndex) % comments.length];

        rows.push({
          game_id: gameId,
          user_id: userId,
          rating,
          comment,
          created_at: SEED_CREATED_AT,
        });

        // منع تكرار الزوج حتى ضمن البيانات التي نبنيها
        existingPairs.add(pairKey);
      }
    }

    if (rows.length > 0) {
      await context.bulkInsert('reviews', rows, { transaction });
    }

    console.log(`Reviews seeder: inserted ${rows.length} reviews.`);
  });
}

export async function down({
  context,
}: {
  context: QueryInterface;
}) {
  await context.sequelize.transaction(async (transaction) => {
    const games = await context.sequelize.query<{
      id: number;
    }>(
      `SELECT id
         FROM games
        WHERE name IN (:names)`,
      {
        replacements: {
          names: reviewSeeds.map((seed) => seed.game),
        },
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    const gameIds = games.map((game) => game.id);

    if (gameIds.length === 0) return;

    await context.bulkDelete(
      'reviews',
      {
        game_id: gameIds,
        created_at: SEED_CREATED_AT,
      },
      { transaction },
    );
  });
}
