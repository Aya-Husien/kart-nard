import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import '../auth/session.types.js';
import { SessionGuard } from '../auth/guards/session.guard.js';
import { AssistantThrottlerGuard } from './assistant-throttler.guard.js';
import { AssistantService } from './assistant.service.js';
import { ChatRequestDto, ChatResponseDto } from './dto/chat.dto.js';

@ApiTags('Assistant')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'Sign in first' })
// Rate limit first (cheap), then require an active signed-in account.
@UseGuards(AssistantThrottlerGuard, SessionGuard)
@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Post('chat')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Ask the shop assistant',
    description:
      'Signed-in users only (session cookie). Stateless: the frontend sends the last turns. Customers can also ask about their own orders.',
  })
  @ApiOkResponse({ type: ChatResponseDto })
  async chat(@Body() dto: ChatRequestDto, @Req() req: Request): Promise<ChatResponseDto> {
    const reply = await this.assistant.chat(dto.message, dto.history, req.session.userId);
    return { reply };
  }
}
