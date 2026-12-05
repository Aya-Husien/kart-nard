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

export class ChatResponseDto {
  @ApiProperty()
  reply!: string;

  @ApiPropertyOptional({ type: () => PendingActionDto, description: 'Present when an order is waiting for the confirm button' })
  pending_action?: PendingActionDto;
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
