import { describe, expect, it, vi } from 'vitest';
import { SessionGuard } from '../auth/guards/session.guard.js';
import { AssistantController } from './assistant.controller.js';
import { AssistantThrottlerGuard } from './assistant-throttler.guard.js';

describe('AssistantController', () => {
  it('requires a signed-in account (and rate limits) before anything runs', () => {
    const guards = Reflect.getMetadata('__guards__', AssistantController) as unknown[];
    expect(guards).toEqual([AssistantThrottlerGuard, SessionGuard]);
  });

  it('passes the session user id (never one from the body) to the assistant', async () => {
    const assistant = { chat: vi.fn().mockResolvedValue('hi') };
    const controller = new AssistantController(assistant as never);
    const res = await controller.chat({ message: 'm', history: [] }, { session: { userId: 7 } } as never);
    expect(assistant.chat).toHaveBeenCalledWith('m', [], 7);
    expect(res).toEqual({ reply: 'hi' });
  });
});
