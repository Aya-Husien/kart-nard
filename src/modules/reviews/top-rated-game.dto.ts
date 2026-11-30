
import { ApiProperty } from '@nestjs/swagger';
import type { Media } from '../media/media.model.js';
import type { GameRatingStats } from './reviews.service.js';
import type { Game } from '../../games/game.model.js';
import { GameListItemDto } from '../../games/dto/game-list-item.dto.js';

export class TopRatedGameDto extends GameListItemDto {
  @ApiProperty({ example: '4.50' })
  rating_avg!: string;

  @ApiProperty()
  rating_count!: number;

  static withStats(
    game: Game,
    primary: Media | undefined,
    stats: GameRatingStats,
  ): TopRatedGameDto {
    return {
      ...GameListItemDto.of(game, primary),
      rating_avg: stats.rating_avg,
      rating_count: stats.rating_count,
    };
  }
}
