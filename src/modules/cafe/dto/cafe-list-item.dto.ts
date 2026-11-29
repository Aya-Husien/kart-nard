import { ApiProperty } from '@nestjs/swagger';
import { toPublicUrl } from '../../media/media-url.js';
import type { Media } from '../../media/media.model.js';
import type { Cafe } from '../cafe.model.js';
import { CafeResponseDto } from './cafe-response.dto.js';

export class CafeListItemDto extends CafeResponseDto {
  @ApiProperty({ type: String, nullable: true, description: 'Primary image URL of the cafe' })
  primary_image_url!: string | null;

  static of(cafe: Cafe, primary?: Media): CafeListItemDto {
    return {
      ...CafeResponseDto.from(cafe),
      primary_image_url: primary?.media_url ? toPublicUrl(primary.media_url) : null,
    };
  }
}
