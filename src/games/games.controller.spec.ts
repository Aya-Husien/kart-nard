import { describe, it, expect, vi } from 'vitest';
import { GamesController } from './controllers/games.controller.js';

describe('GamesController', () => {
  it('passes the query straight to the service', async () => {
    const page = { items: [], next_cursor: null, has_more: false };
    const service = { findAll: vi.fn().mockResolvedValue(page) };
    const controller = new GamesController(service as any);

    expect(await controller.findAll({ q: 'شطرنج' })).toBe(page);
    expect(service.findAll).toHaveBeenCalledWith({ q: 'شطرنج' });
  });
});
