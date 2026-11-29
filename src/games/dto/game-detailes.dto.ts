// src/games/dto/game-detail.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import { MediaResponseDto } from '../../modules/media/dto/media-response.dto.js';
import { toPublicUrl } from '../../modules/media/media-url.js';
import type { Media } from '../../modules/media/media.model.js';
import type { Game } from '../game.model.js';
import { GameResponseDto } from './game-response.dto.js';

export class GameDetailDto extends GameResponseDto {
  @ApiProperty({ type: () => MediaResponseDto, isArray: true, description: 'All media, primary image first' })
  media!: MediaResponseDto[];

  static withMedia(game: Game, media: Media[]): GameDetailDto {
    return {
      ...GameResponseDto.from(game),
      media: media.map((m) => ({
        id: m.id,
        url: toPublicUrl(m.media_url),
        media_type: m.media_type,
        is_primary: m.is_primary,
      })),
    };
  }
}