import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { GAME_LEVELS, type GameLevel } from '../game.model.js';

/** Orders for GET /games?sort=. Ties are broken by id in the same direction. */
export const GAME_SORTS = ['newest', 'name', 'rent-asc', 'rent-desc', 'buy-asc', 'buy-desc'] as const;
export type GameSort = (typeof GAME_SORTS)[number];

/** Query string for GET /games. Every filter is optional and they combine with AND. */
export class GameQueryDto {
  @ApiPropertyOptional({
    description:
      'Search words. Each word must appear in the game name. ' +
      'Arabic letter variants (أ/إ/آ/ا, ة/ه, ى/ي), diacritics and Arabic digits are ignored.',
    maxLength: 100,
  })
  @IsOptional()
  @IsString()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ type: Number })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  category_id?: number;

  @ApiPropertyOptional({ enum: GAME_LEVELS })
  @IsOptional()
  @IsIn(GAME_LEVELS)
  level_game?: GameLevel;

  @ApiPropertyOptional({
    type: Number,
    description: "Player's age: games with min_age <= age",
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(120)
  age?: number;

  @ApiPropertyOptional({
    type: Number,
    description: 'Number of players: min_players <= players <= max_players',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  players?: number;

  @ApiPropertyOptional({
    type: Number,
    description: 'Minimum rental price per day',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  min_price?: number;

  @ApiPropertyOptional({
    type: Number,
    description: 'Maximum rental price per day',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  max_price?: number;

  @ApiPropertyOptional({
    type: Number,
    description:
      'Maximum play duration in minutes. When set, results are sorted by duration: ' +
      'games matching it exactly first, then shorter ones in descending order (ties: newest first).',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  max_duration?: number;

  @ApiPropertyOptional({
    type: Number,
    description: 'Range of players (with max_players): games whose [min_players, max_players] overlaps it. Alone: games for at least this many players.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  min_players?: number;

  @ApiPropertyOptional({
    type: Number,
    description: 'Range of players (with min_players): games whose [min_players, max_players] overlaps it. Alone: games that can start with this many players or fewer.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  max_players?: number;

  @ApiPropertyOptional({
    type: Number,
    description: "Lowest game age rating: games whose min_age >= this (e.g. 12 for '12+').",
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(120)
  min_age?: number;

  @ApiPropertyOptional({
    type: Number,
    description: "Highest game age rating: games whose min_age <= this (e.g. 7 for 'under 8').",
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(120)
  max_age?: number;

  @ApiPropertyOptional({
    type: Number,
    description: 'Minimum play duration in minutes (with max_duration it is a range).',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  min_duration?: number;

  @ApiPropertyOptional({
    enum: GAME_SORTS,
    description:
      'Order of the list: newest (id DESC, the default), name (A→Z), rent-asc / rent-desc (rental price per day), ' +
      'buy-asc / buy-desc (purchase price). Ties keep a stable id order, and next_cursor follows the chosen order. ' +
      'When set, it replaces the duration order that max_duration alone gives.',
  })
  @IsOptional()
  @IsIn(GAME_SORTS)
  sort?: GameSort;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      'true: only ACTIVE games with stock left. Omit to list every game, including INACTIVE ones.',
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  available?: boolean;

  @ApiPropertyOptional({
    description:
      'next_cursor from the previous page. Drop it whenever a filter changes.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;
}
