import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { GAME_LEVELS, GAME_STATUSES, type GameTier,GAME_TIERS, type GameLevel, type GameStatus } from '../game.model.js';

const PRICE_REGEX = /^\d{1,10}(\.\d{1,2})?$/;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateGameDto {
  @ApiProperty({ maxLength: 200 })
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(200)
  name!: string;

  @ApiProperty()
  @Transform(trim) @IsString() @IsNotEmpty()
  description!: string;

  @ApiProperty({ minimum: 1 })
  @IsInt() @IsNotEmpty() @Min(1)
  category_id!: number;

  @ApiProperty({ example: '19.99', description: 'Decimal string, max 2 fraction digits' })
  @IsString() @IsNotEmpty() @Matches(PRICE_REGEX, { message: 'purchase_price must be a decimal string like "19.99"' })
  purchase_price!: string;

  @ApiProperty({ example: '2.50' })
  @IsString() @IsNotEmpty() @Matches(PRICE_REGEX, { message: 'rental_price_per_day must be a decimal string like "2.50"' })
  rental_price_per_day!: string;

  @ApiProperty({ minimum: 0, default: 0 })
  @IsNotEmpty() @IsInt() @Min(0)
  stock_quantity?: number;

  @ApiProperty({ enum: GAME_STATUSES, default: 'ACTIVE' })
  @IsNotEmpty() @IsIn(GAME_STATUSES)
  status?: GameStatus;

  @ApiProperty({ minimum: 1 })
  @IsInt() @Min(1) @IsNotEmpty()
  min_age!: number;

  @ApiProperty({ enum: GAME_LEVELS })
  @IsIn(GAME_LEVELS) @IsNotEmpty()
  level_game!: GameLevel;

  @ApiProperty({ minimum: 1 })
  @IsInt() @Min(1) @IsNotEmpty()
  min_players!: number;

  @ApiProperty({ minimum: 1 })
  @IsInt() @Min(1) @IsNotEmpty()
  max_players!: number;

  @ApiProperty({ minimum: 1 })
  @IsInt() @Min(1) @IsNotEmpty()
  play_duration_minutes!: number;

  @ApiProperty({ enum: GAME_TIERS })
  @IsIn(GAME_TIERS) @IsNotEmpty()
  subscription_tier!: GameTier;
}