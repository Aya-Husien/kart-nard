import { describe, expect, it, vi } from 'vitest';
import { SessionGuard } from '../auth/guards/session.guard.js';
import { CustomerOrdersGuard } from '../orders/guards/order-role.guard.js';
import { AssistantController } from './assistant.controller.js';
import { AssistantThrottlerGuard } from './assistant-throttler.guard.js';

const guardsOf = (key: keyof AssistantController) =>
  Reflect.getMetadata('__guards__', AssistantController.prototype[key] as object) as unknown[] | undefined;

describe('AssistantController', () => {
  const assistant = { chat: vi.fn().mockResolvedValue({ reply: 'hi' }) };
  const actions = { confirm: vi.fn().mockResolvedValue({ status: 'created' }), cancel: vi.fn().mockResolvedValue({ cancelled: true }) };
  const controller = new AssistantController(assistant as never, actions as never);
  const req = { session: { userId: 7 } } as never;

  it('requires a signed-in account (and rate limits) before anything runs', () => {
    expect(Reflect.getMetadata('__guards__', AssistantController)).toEqual([AssistantThrottlerGuard, SessionGuard]);
  });

  it('only a CUSTOMER can confirm or cancel an order draft', () => {
    expect(guardsOf('confirm')).toEqual([CustomerOrdersGuard]);
    expect(guardsOf('cancel')).toEqual([CustomerOrdersGuard]);
  });

  it('passes the session user id (never one from the body) to the assistant', async () => {
    expect(await controller.chat({ message: 'm', history: [] }, req)).toEqual({ reply: 'hi' });
    expect(assistant.chat).toHaveBeenCalledWith('m', [], 7);
  });

  it('confirms and cancels with the session user only', async () => {
    await controller.confirm({ draft_id: 'd' }, req);
    await controller.cancel({ draft_id: 'd' }, req);
    expect(actions.confirm).toHaveBeenCalledWith(7, 'd');
    expect(actions.cancel).toHaveBeenCalledWith(7, 'd');
  });
});
