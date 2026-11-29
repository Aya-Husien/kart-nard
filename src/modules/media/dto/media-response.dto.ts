import { ApiProperty } from '@nestjs/swagger';
import { MEDIA_TYPES, type MediaType } from '../media.constants.js';
import { toPublicUrl } from '../media-url.js';
import type { Media } from '../media.model.js';

export class MediaResponseDto {
  @ApiProperty() id!: number;
  @ApiProperty({ example: 'http://localhost:3000/uploads/game/3f2a-c1.png' }) url!: string;
  @ApiProperty({ enum: MEDIA_TYPES }) media_type!: MediaType;
  @ApiProperty() is_primary!: boolean;

  static from(m: Media): MediaResponseDto {
    return { id: m.id, url: toPublicUrl(m.media_url), media_type: m.media_type, is_primary: m.is_primary };
  }
}