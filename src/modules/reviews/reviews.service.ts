// src/modules/reviews/reviews.service.ts
import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';

export interface GameRatingStats {
  game_id: number;
  rating_avg: string; // مثل "4.50" (numeric من pg بيرجع string)
  rating_count: number;
}

@Injectable()
export class ReviewsService {
  constructor(@InjectConnection() private readonly sequelize: Sequelize) {}

  /** المتوسط الحي من reviews. الترتيب بالمتوسط الدقيق (مو المقرّب)، ثم العدد، ثم الـ id */
  findTopRatedStats(limit: number, minReviewsExclusive: number): Promise<GameRatingStats[]> {
    return this.sequelize.query<GameRatingStats>(
      `SELECT game_id,
              ROUND(AVG(rating), 2) AS rating_avg,
              COUNT(*)::int         AS rating_count
         FROM reviews
        GROUP BY game_id
       HAVING COUNT(*) > :min
        ORDER BY AVG(rating) DESC, COUNT(*) DESC, game_id DESC
        LIMIT :limit`,
      { replacements: { min: minReviewsExclusive, limit }, type: QueryTypes.SELECT },
    );
  }
}