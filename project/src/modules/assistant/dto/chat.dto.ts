import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { MAX_HISTORY_MESSAGES, MAX_MESSAGE_CHARS } from '../assistant.constants.js';

export class ChatTurnDto {
  @ApiProperty({ enum: ['user', 'assistant'] })
  @IsIn(['user', 'assistant'])
  role!: 'user' | 'assistant';

  @ApiProperty({ maxLength: MAX_MESSAGE_CHARS })
  @IsString()
  @MaxLength(MAX_MESSAGE_CHARS)
  content!: string;
}

export class ChatRequestDto {
  @ApiProperty({ description: 'The customer message', maxLength: MAX_MESSAGE_CHARS })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_MESSAGE_CHARS)
  message!: string;

  @ApiPropertyOptional({
    type: () => ChatTurnDto,
    isArray: true,
    description: `Previous turns kept by the frontend (only the last ${MAX_HISTORY_MESSAGES} are used). Untrusted.`,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ChatTurnDto)
  history?: ChatTurnDto[];
}

export class PendingActionDto {
  @ApiProperty({ description: 'Send it to POST /assistant/confirm (or /cancel) when the customer presses the button' })
  draft_id!: string;

  @ApiProperty({ example: 600 })
  expires_in_seconds!: number;

  @ApiProperty({
    description:
      'What will be created: order_type, items (name, quantity, unit_price, line_total, rental_days/start_date/end_date for rentals), address, coupon_code, subtotal, discount, total',
    type: 'object',
    additionalProperties: true,
  })
  summary!: object;
}

export class GameCardDto {
  @ApiProperty() game_id!: number;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String, description: 'Main picture (absolute URL) or null' }) image_url!: string | null;
  @ApiProperty({ description: "The assistant's one line on why it fits (max 60 characters)" }) reason!: string;
  @ApiProperty({ example: '15000.00' }) rental_price_per_day!: string;
  @ApiProperty({ example: '90000.00' }) purchase_price!: string;
  @ApiProperty({ description: 'Copies available now (always > 0 here)' }) available_quantity!: number;
  @ApiProperty() min_players!: number;
  @ApiProperty() max_players!: number;
  @ApiProperty() play_duration_minutes!: number;
  @ApiProperty() min_age!: number;
  @ApiProperty({ enum: ['EASY', 'MEDIUM', 'HARD'] }) level_game!: string;
}

export class ChatResponseDto {
  @ApiProperty()
  reply!: string;

  @ApiPropertyOptional({ type: () => PendingActionDto, description: 'Present when an order is waiting for the confirm button' })
  pending_action?: PendingActionDto;

  @ApiPropertyOptional({
    type: () => GameCardDto,
    isArray: true,
    description: 'Present when the assistant recommended games: show them as cards under the reply (1-3, best first). Read from the database, never typed by the model.',
  })
  games?: GameCardDto[];
}

export class DraftActionDto {
  @ApiProperty({ description: 'draft_id from pending_action' })
  @IsUUID()
  draft_id!: string;
}

export class ConfirmResponseDto {
  @ApiProperty({ enum: ['created', 'failed', 'expired'] })
  status!: 'created' | 'failed' | 'expired';

  @ApiProperty({ description: 'Friendly text to show to the customer. Never a raw error.' })
  message!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  order?: { id: number; status: string; total_amount: number };
}

export class CancelResponseDto {
  @ApiProperty()
  cancelled!: boolean;

  @ApiProperty()
  message!: string;
}
