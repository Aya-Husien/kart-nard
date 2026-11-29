import { ApiProperty } from '@nestjs/swagger';
import { availableQuantity } from '../game-availability.js';
import { GAME_TIERS, type Game, type GameLevel, type GameStatus, type GameTier } from '../game.model.js';

export class GameResponseDto {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty() description!: string;
  @ApiProperty() category_id!: number;
  @ApiProperty({ example: '19.99' }) purchase_price!: string;
  @ApiProperty({ example: '2.50' }) rental_price_per_day!: string;
  @ApiProperty({ description: 'Units currently available (stock minus rented)' })
  available_quantity!: number;
  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE'] }) status!: GameStatus;
  @ApiProperty() min_age!: number;
  @ApiProperty({ enum: ['EASY', 'MEDIUM', 'HARD'] }) level_game!: GameLevel;
  @ApiProperty({ enum: GAME_TIERS }) subscription_tier!: GameTier;
  @ApiProperty() min_players!: number;
  @ApiProperty() max_players!: number;
  @ApiProperty() play_duration_minutes!: number;
  @ApiProperty() created_at!: Date;
  @ApiProperty() updated_at!: Date;

  static from(g: Game): GameResponseDto {
    return {
      id: g.id, name: g.name, description: g.description, category_id: g.category_id,
      purchase_price: g.purchase_price, rental_price_per_day: g.rental_price_per_day,
      available_quantity: availableQuantity(g),
      status: g.status, min_age: g.min_age, level_game: g.level_game,
      subscription_tier: g.subscription_tier,
      min_players: g.min_players, max_players: g.max_players,
      play_duration_minutes: g.play_duration_minutes,
      created_at: g.createdAt, updated_at: g.updatedAt,
    };
  }
}