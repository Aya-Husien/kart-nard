import { Injectable, NotFoundException } from '@nestjs/common';
import { InteractionDb } from '../game-interactions/interaction-db.service.js';
import { pagination, validateId } from '../game-interactions/interaction-policy.js';
import type { PaginationDto } from '../game-interactions/dto/pagination.dto.js';

export interface FavoriteGame {
  game_id: number;
  name: string;
  primary_image: string | null;
  purchase_price: string;
  rental_price_per_day: string;
  status: 'ACTIVE' | 'INACTIVE';
  is_favorite: true;
}

@Injectable()
export class FavoritesService {
  constructor(private readonly db: InteractionDb) { }

  async add(userId: number, gameId: number) {
    validateId(gameId);
    const [result] = await this.db.select<{ game_id: number; inserted: boolean }>(`
      WITH game AS (
        SELECT id FROM games WHERE id = $gameId AND status = 'ACTIVE' FOR SHARE
      ), inserted AS (
        INSERT INTO favorites (user_id, game_id)
        SELECT $userId, id FROM game
        ON CONFLICT (user_id, game_id) DO NOTHING RETURNING id
      )
      SELECT game.id AS game_id, EXISTS (SELECT 1 FROM inserted) AS inserted FROM game
    `, { userId, gameId });
    if (!result) throw new NotFoundException('Active game not found');
    return {
      message: result.inserted ? 'Game added to favorites' : 'Game is already in favorites',
      game_id: gameId, is_favorite: true
    };
  }

  async remove(userId: number, gameId: number) {
    validateId(gameId);
    await this.db.select<{ id: number }>(`
      WITH removed AS (
        DELETE FROM favorites WHERE user_id = $userId AND game_id = $gameId RETURNING id
      ) SELECT id FROM removed
    `, { userId, gameId });
    // Idempotent removal: repeated clicks/retries keep the desired state.
    return { message: 'Game removed from favorites', game_id: gameId, is_favorite: false };
  }

  async findAll(userId: number, query: PaginationDto) {
    const { page, limit, offset } = pagination(query);

    const [result] = await this.db.select<{
      items: FavoriteGame[];
      total: number;
    }>(
      `
    WITH page_rows AS (
      SELECT
        f.id AS favorite_id,
        g.id AS game_id,
        g.name,
        m.media_url AS primary_image,
        g.purchase_price::text AS purchase_price,
        g.rental_price_per_day::text AS rental_price_per_day,
        g.status,
        true AS is_favorite
      FROM favorites f
      JOIN games g ON g.id = f.game_id
      LEFT JOIN LATERAL (
        SELECT media_url
        FROM media
        WHERE owner_id = g.id
          AND owner_type = 'GAME'
          AND is_primary = true
        ORDER BY id
        LIMIT 1
      ) m ON true
      WHERE f.user_id = $userId
      ORDER BY f.id DESC
      LIMIT $limit OFFSET $offset
    )
    SELECT
      COALESCE(
        jsonb_agg(
          to_jsonb(p) - 'favorite_id'
          ORDER BY p.favorite_id DESC
        ),
        '[]'::jsonb
      ) AS items,
      (
        SELECT COUNT(*)::integer
        FROM favorites
        WHERE user_id = $userId
      ) AS total
    FROM page_rows p
    `,
      { userId, limit, offset },
    );

    return {
      message: 'Favorites retrieved successfully',
      items: result?.items ?? [],
      total: result?.total ?? 0,
      page,
      limit,
    };
  }
}
