import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AssistantThrottlerGuard } from './assistant-throttler.guard.js';

describe('AssistantThrottlerGuard', () => {
  it('replaces the generic throttler error with a friendly message', () => {
    const guard = Object.create(AssistantThrottlerGuard.prototype) as { throwThrottlingException(): Promise<void> };
    try {
      void guard.throwThrottlingException();
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).message).toBe('حاول بعد قليل 🙏');
      expect((error as HttpException).getStatus()).toBe(429);
    }
  });
});
