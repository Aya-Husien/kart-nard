import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { GAME_LEVELS, GAME_STATUSES, GAME_TIERS, type GameLevel, type GameStatus, type GameTier } from '../game.model.js';

const PRICE_REGEX = /^\d{1,10}(\.\d{1,2})?$/;
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class AdminCreateGameDto {
  @ApiProperty({ maxLength: 200 }) @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(200)
  name!: string;
  @ApiProperty() @Transform(trim) @IsString() @IsNotEmpty()
  description!: string;
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1)
  category_id!: number;
  @ApiProperty({ example: '19.99' }) @IsString() @Matches(PRICE_REGEX)
  purchase_price!: string;
  @ApiProperty({ example: '2.50' }) @IsString() @Matches(PRICE_REGEX)
  rental_price_per_day!: string;
  @ApiProperty({ minimum: 0 }) @Type(() => Number) @IsInt() @Min(0)
  stock_quantity!: number;
  @ApiPropertyOptional({ enum: GAME_STATUSES, default: 'ACTIVE' }) @IsOptional() @IsIn(GAME_STATUSES)
  status?: GameStatus;
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1)
  min_age!: number;
  @ApiProperty({ enum: GAME_LEVELS }) @IsIn(GAME_LEVELS)
  level_game!: GameLevel;
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1)
  min_players!: number;
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1)
  max_players!: number;
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1)
  play_duration_minutes!: number;
  @ApiProperty({ enum: GAME_TIERS }) @IsIn(GAME_TIERS)
  subscription_tier!: GameTier;
  @ApiProperty({ description: 'Zero-based index of the required primary image in files[]', minimum: 0 })
  @Type(() => Number) @IsInt() @Min(0)
  primary_index!: number;
}
