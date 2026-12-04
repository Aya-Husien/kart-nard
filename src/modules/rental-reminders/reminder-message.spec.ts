import { describe, expect, it } from 'vitest';
import { reminderEmail } from './reminder-message.js';

const base = { id: 1, order_id: 17, game_name: 'Chess', quantity: 2, email: 'test@example.com', event_date: '2026-12-05', attempts: 1 };
describe('Rental reminder message', () => {
  it.each(['DELIVERING','PICKUP','RETURN'] as const)('includes the order, game and quantity for %s', (kind) => {
    const result = reminderEmail({ ...base, kind });
    expect(result.text).toContain('Order #17');
    expect(result.text).toContain('Game: Chess');
    expect(result.text).toContain('Quantity: 2');
    if (kind !== 'DELIVERING') expect(result.text).toContain(base.event_date);
  });
  it('distinguishes actual return from requested pickup', () => {
    expect(reminderEmail({ ...base, kind: 'PICKUP' }).subject).toContain('delivery reminder');
    expect(reminderEmail({ ...base, kind: 'RETURN' }).subject).toContain('return reminder');
  });
});
