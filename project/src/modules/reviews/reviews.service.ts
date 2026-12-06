import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InteractionDb } from '../game-interactions/interaction-db.service.js';
import type { ReviewData } from '../game-interactions/game-interaction-query.service.js';
import { pagination, validateId } from '../game-interactions/interaction-policy.js';
import { REVIEW_ELIGIBILITY } from '../game-interactions/review-eligibility.sql.js';
import type { PaginationDto } from '../game-interactions/dto/pagination.dto.js';
import type { CreateReviewDto } from './dto/create-review.dto.js';
import type { UpdateReviewDto } from './dto/update-review.dto.js';

// Keep the public contract used by the existing Top Rated Games feature.
export interface GameRatingStats {
  game_id: number;
  rating_avg: string;
  rating_count: number;
}

export interface PublicReview extends ReviewData { user_name: string }
interface ReviewList { items: PublicReview[]; total: number; average_rating: number | null }

@Injectable()
export class ReviewsService {
  constructor(private readonly db: InteractionDb) {}

  /** Live rating statistics. Preserve the original ranking and response contract. */
  findTopRatedStats(
    limit: number,
    minReviewsExclusive: number,
  ): Promise<GameRatingStats[]> {
    return this.db.select<GameRatingStats>(
      `SELECT game_id,
              ROUND(AVG(rating), 2) AS rating_avg,
              COUNT(*)::int         AS rating_count
         FROM reviews
        GROUP BY game_id
       HAVING COUNT(*) > $min
        ORDER BY AVG(rating) DESC, COUNT(*) DESC, game_id DESC
        LIMIT $limit`,
      { min: minReviewsExclusive, limit },
    );
  }

  async create(userId: number, gameId: number, dto: CreateReviewDto) {
    validateId(gameId);
    const [result] = await this.db.select<{ eligible: boolean; review: ReviewData | null }>(`
      WITH game AS (
        SELECT id FROM games WHERE id = $gameId AND status = 'ACTIVE' FOR SHARE
      ), eligibility AS (
        SELECT id, ${REVIEW_ELIGIBILITY} AS eligible FROM game
      ), inserted AS (
        INSERT INTO reviews (user_id, game_id, rating, comment)
        SELECT $userId, id, $rating, $comment FROM eligibility WHERE eligible
        ON CONFLICT (user_id, game_id) DO NOTHING
        RETURNING id, game_id, rating, comment, created_at
      )
      SELECT e.eligible, (SELECT to_jsonb(i) FROM inserted i) AS review FROM eligibility e
    `, { userId, gameId, rating: dto.rating, comment: dto.comment?.trim() || null });
    if (!result) throw new NotFoundException('Active game not found');
    if (!result.eligible) throw new ForbiddenException('Complete a rental or purchase of this game before reviewing it');
    if (!result.review) throw new ConflictException('You have already reviewed this game');
    return { message: 'Review created successfully', ...result.review };
  }

  async update(userId: number, reviewId: number, dto: UpdateReviewDto) {
    validateId(reviewId);
    const hasRating = dto.rating !== undefined;
    const hasComment = dto.comment !== undefined;
    if (!hasRating && !hasComment) throw new BadRequestException('Provide rating or comment');
    const [review] = await this.db.select<ReviewData>(`
      WITH updated AS (
        UPDATE reviews SET
          rating = CASE WHEN $hasRating::boolean THEN $rating::integer ELSE rating END,
          comment = CASE WHEN $hasComment::boolean THEN $comment::text ELSE comment END
        WHERE id = $reviewId AND user_id = $userId
        RETURNING id, game_id, rating, comment, created_at
      ) SELECT * FROM updated
    `, { userId, reviewId, hasRating, hasComment, rating: dto.rating ?? null,
      comment: dto.comment?.trim() || null });
    if (!review) throw new NotFoundException('Review not found');
    return { message: 'Review updated successfully', ...review };
  }

  async remove(userId: number, reviewId: number) {
    validateId(reviewId);
    const [review] = await this.db.select<{ id: number }>(`
      WITH removed AS (
        DELETE FROM reviews WHERE id = $reviewId AND user_id = $userId RETURNING id
      ) SELECT id FROM removed
    `, { userId, reviewId });
    if (!review) throw new NotFoundException('Review not found');
    return { message: 'Review deleted successfully' };
  }

  async adminRemove(reviewId: number) {
    validateId(reviewId);
    const [review] = await this.db.select<{ id: number }>(`
      WITH removed AS (DELETE FROM reviews WHERE id = $reviewId RETURNING id)
      SELECT id FROM removed
    `, { reviewId });
    if (!review) throw new NotFoundException('Review not found');
    return { message: 'Review deleted successfully' };
  }

  async findByGame(gameId: number, query: PaginationDto) {
    validateId(gameId);
    const { page, limit, offset } = pagination(query);
    const [result] = await this.db.select<ReviewList>(`
      WITH game AS (SELECT id FROM games WHERE id = $gameId AND status = 'ACTIVE'),
      stats AS (
        SELECT COUNT(*)::integer AS total, AVG(rating)::numeric(3,2)::double precision AS average_rating
        FROM reviews WHERE game_id = $gameId
      ), page_rows AS (
        SELECT r.id, r.game_id, u.name AS user_name, r.rating, r.comment, r.created_at
        FROM reviews r JOIN users u ON u.id = r.user_id
        WHERE r.game_id = $gameId ORDER BY r.id DESC LIMIT $limit OFFSET $offset
      )
      SELECT s.total, s.average_rating,
        (SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id DESC), '[]'::jsonb) FROM page_rows p) AS items
      FROM game CROSS JOIN stats s
    `, { gameId, limit, offset });
    if (!result) throw new NotFoundException('Active game not found');
    return { message: 'Reviews retrieved successfully', items: result.items, total: result.total,
      reviews_count: result.total, average_rating: result.average_rating, page, limit };
  }
}
