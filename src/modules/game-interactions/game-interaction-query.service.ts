import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import '../auth/session.types.js';
import { AuthService } from '../auth/auth.service.js';
import { InteractionDb } from './interaction-db.service.js';
import { REVIEW_ELIGIBILITY } from './review-eligibility.sql.js';
import { validateId } from './interaction-policy.js';

export interface ReviewData {
  id: number;
  game_id: number;
  rating: number;
  comment: string | null;
  created_at: string | Date;
}

interface ListMetadata {
  game_id: number;
  is_favorite: boolean;
  average_rating: number | null;
  reviews_count: number;
}

interface DetailMetadata extends Omit<ListMetadata, 'game_id'> {
  can_review: boolean;
  my_review: ReviewData | null;
}

@Injectable()
export class GameInteractionQueryService {
  constructor(
    private readonly db: InteractionDb,
    private readonly auth: AuthService,
  ) {}

  // Public browsing remains available if a previous session is no longer valid.
  async resolveViewerId(req: Request): Promise<number | null> {
    const userId = req.session?.userId;
    if (!userId) return null;
    try {
      const user = await this.auth.currentUser(userId);
      return user.role === 'CUSTOMER' ? userId : null;
    } catch (error) {
      if (error instanceof UnauthorizedException) return null;
      throw error;
    }
  }

  // Call with plain game DTOs, not Sequelize model instances. One query per page.
  async enrichList<T extends { id: number }>(games: T[], userId: number | null = null) {
    if (!games.length) return [];
    const ids = [...new Set(games.map(game => game.id))];
    const rows = await this.db.select<ListMetadata>(`
      WITH stats AS (
        SELECT game_id, AVG(rating)::numeric(3,2)::double precision AS average_rating,
               COUNT(*)::integer AS reviews_count
        FROM reviews WHERE game_id = ANY($ids::integer[]) GROUP BY game_id
      )
      SELECT ids.game_id, (f.id IS NOT NULL) AS is_favorite,
             s.average_rating, COALESCE(s.reviews_count, 0) AS reviews_count
      FROM unnest($ids::integer[]) AS ids(game_id)
      LEFT JOIN stats s ON s.game_id = ids.game_id
      LEFT JOIN favorites f ON f.game_id = ids.game_id AND f.user_id = $userId::integer
    `, { ids, userId });
    const byId = new Map(rows.map(row => [row.game_id, row]));
    return games.map(game => {
      const metadata = byId.get(game.id);
      return { ...game, is_favorite: metadata?.is_favorite ?? false,
        average_rating: metadata?.average_rating ?? null, reviews_count: metadata?.reviews_count ?? 0 };
    });
  }

  // The calling Games service must already have checked game visibility/existence.
  // Pass only a validated CUSTOMER session ID; guests/admins use null.
  async enrichDetail<T extends { id: number }>(game: T, userId: number | null = null) {
    validateId(game.id);
    const [metadata] = await this.db.select<DetailMetadata>(`
      SELECT EXISTS (SELECT 1 FROM favorites WHERE user_id = $userId::integer
                     AND game_id = $gameId::integer) AS is_favorite,
             stats.average_rating, stats.reviews_count,
             ($userId::integer IS NOT NULL AND ${REVIEW_ELIGIBILITY}
                AND mine.id IS NULL) AS can_review,
             CASE WHEN mine.id IS NULL THEN NULL ELSE to_jsonb(mine) END AS my_review
      FROM (
        SELECT AVG(rating)::numeric(3,2)::double precision AS average_rating,
               COUNT(*)::integer AS reviews_count
        FROM reviews WHERE game_id = $gameId::integer
      ) stats
      LEFT JOIN LATERAL (
        SELECT id, game_id, rating, comment, created_at FROM reviews
        WHERE user_id = $userId::integer AND game_id = $gameId::integer
      ) mine ON true
    `, { userId, gameId: game.id });
    return { ...game, ...metadata };
  }
}
