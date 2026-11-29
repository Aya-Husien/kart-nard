
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Game } from '../game.model.js';
import type { Media } from '../../modules/media/media.model.js';
import { toPublicUrl } from '../../modules/media/media-url.js';
import { availableQuantity } from '../game-availability.js';

export class GameListItemDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  category_id!: number;

  @ApiProperty({ example: '19.99' })
  purchase_price!: string;

  @ApiProperty({ example: '2.50' })
  rental_price_per_day!: string;

 @ApiProperty({ description: 'Units currently available (stock minus rented)' })
 available_quantity!: number;

  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE'] })
  status!: Game['status'];

  @ApiProperty()
  min_age!: number;

  @ApiProperty({ enum: ['EASY', 'MEDIUM', 'HARD'] })
  level_game!: Game['level_game'];

  @ApiProperty({ enum: ['A', 'B', 'C'] })
  subscription_tier!: Game['subscription_tier'];

  @ApiProperty()
  min_players!: number;

  @ApiProperty()
  max_players!: number;

  @ApiProperty()
  play_duration_minutes!: number;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Primary image URL of the game',
  })
  primary_image_url!: string | null;

  static of(game: Game, primary?: Media): GameListItemDto {
  return {
    id: game.id,
    name: game.name,
    description: game.description,
    category_id: game.category_id,
    purchase_price: game.purchase_price,
    rental_price_per_day: game.rental_price_per_day,
    available_quantity: availableQuantity(game),
    status: game.status, // ← هاد يلي ناقص
    min_age: game.min_age,
    level_game: game.level_game,
    subscription_tier: game.subscription_tier,
    min_players: game.min_players,
    max_players: game.max_players,
    play_duration_minutes: game.play_duration_minutes,
    primary_image_url: primary?.media_url ? toPublicUrl(primary.media_url) : null,
  };
}
}
