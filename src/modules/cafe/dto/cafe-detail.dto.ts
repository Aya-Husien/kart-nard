import { ApiProperty } from '@nestjs/swagger';
import { GameListItemDto } from '../../../games/dto/game-list-item.dto.js';
import type { Game } from '../../../games/game.model.js';
import { MediaResponseDto } from '../../media/dto/media-response.dto.js';
import type { Media } from '../../media/media.model.js';
import type { Cafe } from '../cafe.model.js';
import { CafeResponseDto } from './cafe-response.dto.js';

export class CafeDetailDto extends CafeResponseDto {
  @ApiProperty({ type: () => MediaResponseDto, isArray: true, description: 'All cafe media, primary image first' })
  media!: MediaResponseDto[];

  @ApiProperty({ type: () => GameListItemDto, isArray: true, description: 'Games selected for the cafe subscription week whose scheduled delivery time has arrived (primary image only)' })
  games!: GameListItemDto[];

  static of(
    cafe: Cafe,
    media: Media[],
    games: { game: Game; primary?: Media }[],
  ): CafeDetailDto {
    return {
      ...CafeResponseDto.from(cafe),
      media: media.map((m) => MediaResponseDto.from(m)),
      games: games.map(({ game, primary }) => GameListItemDto.of(game, primary)),
    };
  }
}
