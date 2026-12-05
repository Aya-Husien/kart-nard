import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import '../auth/session.types.js';
import { AssistantThrottlerGuard } from './assistant-throttler.guard.js';
import { AssistantService } from './assistant.service.js';
import { ChatRequestDto, ChatResponseDto } from './dto/chat.dto.js';

@ApiTags('Assistant')
@UseGuards(AssistantThrottlerGuard)
@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Post('chat')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Ask the shop assistant',
    description:
      'Public. Stateless: the frontend sends the last turns. Signed-in customers can also ask about their own orders.',
  })
  @ApiOkResponse({ type: ChatResponseDto })
  async chat(@Body() dto: ChatRequestDto, @Req() req: Request): Promise<ChatResponseDto> {
    const reply = await this.assistant.chat(dto.message, dto.history, req.session?.userId);
    return { reply };
  }
}
