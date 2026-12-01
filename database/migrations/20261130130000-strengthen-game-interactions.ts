import type { QueryInterface } from 'sequelize';

export async function up(context: QueryInterface): Promise<void> {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `ALTER TABLE reviews
       ADD CONSTRAINT reviews_comment_length_valid
       CHECK (comment IS NULL OR char_length(comment) <= 500)`,
      { transaction },
    );

    await context.addIndex('favorites', ['user_id', 'id'], {
      name: 'favorites_user_page_idx',
      transaction,
    });

    await context.addIndex('reviews', ['game_id', 'id'], {
      name: 'reviews_game_page_idx',
      transaction,
    });
  });
}

export async function down(context: QueryInterface): Promise<void> {
  await context.sequelize.transaction(async (transaction) => {
    await context.removeIndex('reviews', 'reviews_game_page_idx', {
      transaction,
    });

    await context.removeIndex('favorites', 'favorites_user_page_idx', {
      transaction,
    });

    await context.removeConstraint('reviews', 'reviews_comment_length_valid', {
      transaction,
    });
  });
}