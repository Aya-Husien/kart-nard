import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import '../auth/session.types.js';
import { SessionGuard } from '../auth/guards/session.guard.js';
import { CustomerOrdersGuard } from '../orders/guards/order-role.guard.js';
import { OrderActionsService } from './actions/order-actions.service.js';
import { AssistantThrottlerGuard } from './assistant-throttler.guard.js';
import { AssistantService } from './assistant.service.js';
import {
  CancelResponseDto,
  ChatRequestDto,
  ChatResponseDto,
  ConfirmResponseDto,
  DraftActionDto,
} from './dto/chat.dto.js';

@ApiTags('Assistant')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'Sign in first' })
// Rate limit first (cheap), then require an active signed-in account.
@UseGuards(AssistantThrottlerGuard, SessionGuard)
@Controller('assistant')
export class AssistantController {
  constructor(
    private readonly assistant: AssistantService,
    private readonly actions: OrderActionsService,
  ) {}

  @Post('chat')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Ask the shop assistant',
    description:
      'Signed-in users only (session cookie). Stateless: the frontend sends the last turns. ' +
      'When the assistant prepared an order, `pending_action` is returned: show its summary with a Confirm button. ' +
      'When it recommended games, `games` is returned: show them as cards under the reply.',
  })
  @ApiOkResponse({ type: ChatResponseDto })
  chat(@Body() dto: ChatRequestDto, @Req() req: Request): Promise<ChatResponseDto> {
    return this.assistant.chat(dto.message, dto.history, req.session.userId);
  }

  @Post('confirm')
  @HttpCode(200)
  @UseGuards(CustomerOrdersGuard)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Confirm the order the assistant prepared (Confirm button)',
    description:
      'Creates the order from the stored draft. A draft works once, only for its owner, and expires after 10 minutes. ' +
      'Business problems (no stock, bad dates...) come back as status "failed" with a friendly message.',
  })
  @ApiOkResponse({ type: ConfirmResponseDto })
  confirm(@Body() dto: DraftActionDto, @Req() req: Request): Promise<ConfirmResponseDto> {
    return this.actions.confirm(req.session.userId!, dto.draft_id);
  }

  @Post('cancel')
  @HttpCode(200)
  @UseGuards(CustomerOrdersGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Discard the prepared order (Cancel button)' })
  @ApiOkResponse({ type: CancelResponseDto })
  cancel(@Body() dto: DraftActionDto, @Req() req: Request): Promise<CancelResponseDto> {
    return this.actions.cancel(req.session.userId!, dto.draft_id);
  }
}
