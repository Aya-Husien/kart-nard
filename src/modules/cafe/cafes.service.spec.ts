import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { CafesService } from './cafes.service.js';

const passthrough = { getOrLoad: (_k: string, load: () => Promise<unknown>) => load(), invalidate: async () => undefined };
/** In-memory stand-in with the same contract as the Redis cache. */
const statefulCache = () => {
  const m = new Map<string, unknown>();
  return {
    getOrLoad: async (k: string, load: () => Promise<unknown>) => (m.has(k) ? m.get(k) : (m.set(k, await load()), m.get(k))),
    invalidate: async (k: string) => void m.delete(k),
  };
};

// Only the URL builder is mocked (it reads env); the real DTO factories run.
vi.mock('../media/media-url.js', () => ({
  toPublicUrl: (p: string) => `http://cdn/${p}`,
}));

const cafe = (over: Record<string, unknown> = {}) => ({
  id: 1, name: 'Cafe A', description: 'desc',
  opens_at: '09:00:00', closes_at: '23:30:00',
  address: 'Street 1', phone: '+963900000000', status: 'ACTIVE', ...over,
});
const game = (id: number, over: Record<string, unknown> = {}) => ({
  id, name: `G${id}`, description: 'd', category_id: 1,
  purchase_price: '20.00', rental_price_per_day: '2.00',
  stock_quantity: 5, rented_quantity: 2, status: 'ACTIVE',
  min_age: 8, level_game: 'EASY', subscription_tier: 'A',
  min_players: 2, max_players: 4, play_duration_minutes: 30, ...over,
});
const media = (id: number, path: string, isPrimary = false) => ({
  id, media_url: path, media_type: 'IMAGE', is_primary: isPrimary,
});

describe('CafesService', () => {
  let db: Record<string, any>;
  let cafeModel: { findAll: any; findByPk: any };
  let gameModel: { findAll: any };
  let mediaService: { findByOwners: any };
  let mediaModel: { findOne: any };
  let service: CafesService;

  beforeEach(() => {
    db = { query: vi.fn() };
    cafeModel = { findAll: vi.fn(), findByPk: vi.fn() };
    gameModel = { findAll: vi.fn() };
    mediaService = { findByOwners: vi.fn() };
    mediaModel = { findOne: vi.fn() };
    service = new CafesService(db as any, cafeModel as any, gameModel as any, mediaModel as any, mediaService as any, passthrough as any);
  });

  describe('findAll', () => {
    it('returns [] and skips the media query when there are no cafes', async () => {
      cafeModel.findAll.mockResolvedValue([]);
      expect(await service.findAll()).toEqual([]);
      expect(mediaService.findByOwners).not.toHaveBeenCalled();
    });

    it('queries all cafes regardless of status, maps primary image, trims time, ONE media query (no N+1)', async () => {
      cafeModel.findAll.mockResolvedValue([cafe({ id: 2 }), cafe({ id: 1 })]);
      mediaService.findByOwners.mockResolvedValue(new Map([[2, [media(10, 'cafe/2/a.jpg', true)]]]));

      const res = await service.findAll();

     expect(cafeModel.findAll).toHaveBeenCalledWith({
  order: [['id', 'DESC']],
});
      expect(mediaService.findByOwners).toHaveBeenCalledTimes(1);
      expect(mediaService.findByOwners).toHaveBeenCalledWith('CAFE', [2, 1], { primaryOnly: true });
      expect(res[0]).toMatchObject({ id: 2, opens_at: '09:00', closes_at: '23:30', primary_image_url: 'http://cdn/cafe/2/a.jpg' });
      expect(res[1]).toMatchObject({ id: 1, primary_image_url: null });
    });
  });

  describe('findOne', () => {
    it('throws 404 when the cafe does not exist and runs no other query', async () => {
      cafeModel.findByPk.mockResolvedValue(null);
      await expect(service.findOne(99)).rejects.toBeInstanceOf(NotFoundException);
      expect(mediaService.findByOwners).not.toHaveBeenCalled();
      expect(db.query).not.toHaveBeenCalled();
    });

    it('returns only current-week selected games whose matching rental order items are DELIVERED', async () => {
      cafeModel.findByPk.mockResolvedValue(cafe());
      db.query.mockResolvedValue([{ game_id: 7 }, { game_id: 5 }]);
      gameModel.findAll.mockResolvedValue([game(7), game(5, { status: 'INACTIVE' })]);
      mediaService.findByOwners.mockImplementation(async (type: string) =>
        type === 'CAFE'
          ? new Map([[1, [media(1, 'cafe/1/p.jpg', true), media(2, 'cafe/1/b.jpg')]]])
          : new Map([[7, [media(30, 'game/7/p.jpg', true)]]]),
      );

      const res = await service.findOne(1);

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining("s.status = 'ACTIVE'"),
        expect.objectContaining({ replacements: { cafeId: 1 } }),
      );
      const gamesQuery = db.query.mock.calls[0][0] as string;
      expect(gamesQuery).toContain("oi.status = 'DELIVERED'");
      expect(gamesQuery).toContain("oi.item_type = 'RENTAL'");
      expect(gamesQuery).toContain('oi.game_id = sws.game_id');
      expect(res.media).toEqual([
        { id: 1, url: 'http://cdn/cafe/1/p.jpg', media_type: 'IMAGE', is_primary: true },
        { id: 2, url: 'http://cdn/cafe/1/b.jpg', media_type: 'IMAGE', is_primary: false },
      ]);
      expect(res.games.map((g) => g.id)).toEqual([7, 5]);
      expect(res.games[0]).toMatchObject({ primary_image_url: 'http://cdn/game/7/p.jpg', available_quantity: 3 });
      expect(res.games[0]).not.toHaveProperty('stock_quantity');
      expect(res.games[1]).toMatchObject({ status: 'INACTIVE', primary_image_url: null });
      expect(mediaService.findByOwners).toHaveBeenCalledWith('GAME', [7, 5], { primaryOnly: true });
    });

    it('also returns the games on the cafe shelf (cafe_games) when no subscription week was delivered', async () => {
      cafeModel.findByPk.mockResolvedValue(cafe());
      db.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ game_id: 9 }, { game_id: 4 }]);
      gameModel.findAll.mockResolvedValue([game(9), game(4)]);
      mediaService.findByOwners.mockResolvedValue(new Map());

      const res = await service.findOne(1);

      const shelfQuery = db.query.mock.calls[1][0] as string;
      expect(shelfQuery).toContain('FROM cafe_games AS cg');
      expect(shelfQuery).toContain("g.status = 'ACTIVE'");
      expect(shelfQuery).toContain('g.deleted_at IS NULL');
      expect(res.games.map((g) => g.id)).toEqual([9, 4]);
      expect(mediaService.findByOwners).toHaveBeenCalledWith('GAME', [9, 4], { primaryOnly: true });
    });

    it('returns an empty games array when no current-week order items are DELIVERED or no active subscription exists', async () => {
      cafeModel.findByPk.mockResolvedValue(cafe({ status: 'INACTIVE' }));
      db.query.mockResolvedValue([]);
      mediaService.findByOwners.mockResolvedValue(new Map());

      const res = await service.findOne(1);

      expect(res.games).toEqual([]);
      expect(res.status).toBe('INACTIVE');
      expect(gameModel.findAll).not.toHaveBeenCalled();
      expect(mediaService.findByOwners).toHaveBeenCalledTimes(1);
    });
  });
});

describe('CafesService list cache', () => {
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  let db: any, cafeModel: any, mediaModel: any, mediaService: any, service: CafesService;

  beforeEach(() => {
    db = { transaction: vi.fn(async (cb: any) => cb(tx)), query: vi.fn() };
    cafeModel = { findAll: vi.fn().mockResolvedValue([cafe()]), findByPk: vi.fn() };
    mediaModel = { findOne: vi.fn() };
    mediaService = {
      findByOwners: vi.fn().mockResolvedValue(new Map()),
      attachMany: vi.fn(),
      removeInTransaction: vi.fn(),
    };
    service = new CafesService(db, cafeModel, { findAll: vi.fn() } as any, mediaModel, mediaService, statefulCache() as any);
  });
  const listCalls = async (write: () => Promise<unknown>) => {
    await service.findAll();
    await service.findAll();
    expect(cafeModel.findAll).toHaveBeenCalledTimes(1); // second read came from cache
    await write();
    await service.findAll();
    return cafeModel.findAll.mock.calls.length;
  };

  it('update clears the list cache', async () => {
    const row = { ...cafe(), update: vi.fn() };
    cafeModel.findByPk.mockResolvedValue(row);
    expect(await listCalls(() => service.update(1, { name: 'New' } as any))).toBe(2);
  });

  it('deactivate clears the list cache', async () => {
    const row = { ...cafe(), update: vi.fn() };
    cafeModel.findByPk.mockResolvedValue(row);
    expect(await listCalls(() => service.deactivate(1))).toBe(2);
  });

  it('addMedia clears the list cache, even when attaching fails', async () => {
    cafeModel.findByPk.mockResolvedValue(cafe());
    mediaService.attachMany.mockRejectedValue(new Error('disk'));
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const write = () => service.addMedia(1, [{ buffer: png } as any], {} as any).catch(() => undefined);
    expect(await listCalls(write)).toBe(2);
  });

  it('removeMedia clears the list cache', async () => {
    cafeModel.findByPk.mockResolvedValue(cafe());
    mediaModel.findOne.mockResolvedValue({ is_primary: false, update: vi.fn() });
    expect(await listCalls(() => service.removeMedia(1, 5))).toBe(2);
  });

  it('invalidateListCache (used after a cafe application is approved) clears the list cache', async () => {
    expect(await listCalls(async () => service.invalidateListCache())).toBe(2);
  });

  it('a failed update keeps the cache', async () => {
    cafeModel.findByPk.mockResolvedValue(null);
    await service.findAll();
    await expect(service.update(1, { name: 'x' } as any)).rejects.toBeInstanceOf(NotFoundException);
    await service.findAll();
    expect(cafeModel.findAll).toHaveBeenCalledTimes(1);
  });
});
