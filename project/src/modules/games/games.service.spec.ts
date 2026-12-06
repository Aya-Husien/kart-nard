import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { Op } from 'sequelize';
import { GamesService } from './services/games.service.js';
import { GAMES_PAGE_SIZE } from './games.constants.js';
import { encodeCursor, filtersHash } from './games-cursor.js';

vi.mock('../media/media-url.js', () => ({
  toPublicUrl: (p: string) => `http://cdn/${p}`,
}));

const game = (id: number) => ({
  id,
  name: `G${id}`,
  description: 'd',
  category_id: 1,
  purchase_price: '20.00',
  rental_price_per_day: '2.00',
  stock_quantity: 5,
  rented_quantity: 2,
  status: 'ACTIVE',
  min_age: 8,
  level_game: 'EASY',
  subscription_tier: 'A',
  min_players: 2,
  max_players: 4,
  play_duration_minutes: 30,
});
const games = (fromId: number, count: number) =>
  Array.from({ length: count }, (_, i) => game(fromId - i));

describe('GamesService.findAll', () => {
  let gameModel: { findAll: any; count: any; sequelize: { escape: (v: string) => string } };
  let media: { findByOwners: any };
  let service: GamesService;

  beforeEach(() => {
    gameModel = {
      findAll: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
      sequelize: { escape: (v) => `'${v.replace(/'/g, "''")}'` },
    };
    media = { findByOwners: vi.fn().mockResolvedValue(new Map()) };
    service = new GamesService(gameModel as any, media as any, {} as any);
  });

  const whereOf = () =>
    gameModel.findAll.mock.calls[0][0].where[Op.and] as any[];

  it('returns 10 newest games, a next_cursor and has_more when an 11th row exists', async () => {
    gameModel.findAll.mockResolvedValue(games(30, GAMES_PAGE_SIZE + 1));

    const page = await service.findAll({});

    const opts = gameModel.findAll.mock.calls[0][0];
    expect(opts.order).toEqual([['id', 'DESC']]);
    expect(opts.limit).toBe(GAMES_PAGE_SIZE + 1);
    expect(page.items.map((g) => g.id)).toEqual(
      games(30, GAMES_PAGE_SIZE).map((g) => g.id),
    );
    expect(page.has_more).toBe(true);
    expect(page.next_cursor).toBe(encodeCursor({ id: 21 }, filtersHash({})));
  });

  it('returns next_cursor null on the last page', async () => {
    gameModel.findAll.mockResolvedValue(games(3, 3));
    const page = await service.findAll({});
    expect(page).toMatchObject({ has_more: false, next_cursor: null });
  });

  it('skips the media query when nothing matches', async () => {
    gameModel.findAll.mockResolvedValue([]);
    expect(await service.findAll({ q: 'x' })).toEqual({
      items: [],
      next_cursor: null,
      has_more: false,
      total: 0,
    });
    expect(media.findByOwners).not.toHaveBeenCalled();
  });

  it('loads primary images in one query and hides subscription_tier', async () => {
    gameModel.findAll.mockResolvedValue(games(2, 2));
    media.findByOwners.mockResolvedValue(
      new Map([[2, [{ media_url: 'game/2.png' }]]]),
    );

    const page = await service.findAll({});

    expect(media.findByOwners).toHaveBeenCalledOnce();
    expect(media.findByOwners).toHaveBeenCalledWith('GAME', [2, 1], {
      primaryOnly: true,
    });
    expect(page.items[0].primary_image_url).toBe('http://cdn/game/2.png');
    expect(page.items[1].primary_image_url).toBeNull();
    expect(page.items[0]).not.toHaveProperty('subscription_tier');
  });

  it('continues after the cursor id when the filters match', async () => {
    gameModel.findAll.mockResolvedValue([]);
    const filters = { category_id: 2 };
    await service.findAll({
      ...filters,
      cursor: encodeCursor({ id: 15 }, filtersHash(filters)),
    });
    expect(whereOf()).toContainEqual({ id: { [Op.lt]: 15 } });
  });

  it('returns the total of all matching games and ignores the cursor when counting', async () => {
    gameModel.findAll.mockResolvedValue(games(5, 5));
    gameModel.count.mockResolvedValue(42);
    const filters = { category_id: 2 };

    const page = await service.findAll({
      ...filters,
      cursor: encodeCursor({ id: 15 }, filtersHash(filters)),
    });

    expect(page.total).toBe(42);
    const countWhere = gameModel.count.mock.calls[0][0].where[Op.and] as any[];
    expect(countWhere).toContainEqual({ category_id: 2 });
    expect(countWhere).not.toContainEqual({ id: { [Op.lt]: 15 } });
  });

  it('rejects a cursor made with different filters', async () => {
    const cursor = encodeCursor({ id: 15 }, filtersHash({ category_id: 2 }));
    await expect(service.findAll({ category_id: 3, cursor })).rejects.toThrow(
      BadRequestException,
    );
    expect(gameModel.findAll).not.toHaveBeenCalled();
  });

  it('rejects a malformed cursor', async () => {
    await expect(service.findAll({ cursor: 'not-a-cursor' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects min_price greater than max_price', async () => {
    await expect(
      service.findAll({ min_price: 5, max_price: 2 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('lists INACTIVE games unless available=true', async () => {
    gameModel.findAll.mockResolvedValue([]);
    await service.findAll({});
    expect(whereOf()).toEqual([]);

    gameModel.findAll.mockClear();
    await service.findAll({ available: true });
    expect(whereOf()).toContainEqual({ status: 'ACTIVE' });
  });

  it('maps players and age to range conditions', async () => {
    gameModel.findAll.mockResolvedValue([]);
    await service.findAll({ players: 4, age: 10 });
    expect(whereOf()).toEqual(
      expect.arrayContaining([
        { min_age: { [Op.lte]: 10 } },
        { min_players: { [Op.lte]: 4 } },
        { max_players: { [Op.gte]: 4 } },
      ]),
    );
  });

  it('adds one normalised match condition per search word', async () => {
    gameModel.findAll.mockResolvedValue([]);
    await service.findAll({ q: 'لُعبة  إستراتيجية' });

    const conditions = whereOf();
    expect(conditions).toHaveLength(2);
    // Name only: each condition is a single ILIKE on translate("Game"."name").
    expect(conditions.map((c) => c.attribute.args[0].col)).toEqual([
      'Game.name',
      'Game.name',
    ]);
    const patterns = conditions.map((c) => c.logic);
    expect(patterns).toEqual(['%لعبه%', '%استراتيجيه%']);
  });

  describe('with max_duration', () => {
    const withDuration = (id: number, minutes: number) => ({
      ...game(id),
      play_duration_minutes: minutes,
    });

    it('sorts by duration DESC then id DESC and puts the duration in next_cursor', async () => {
      const rows = Array.from({ length: GAMES_PAGE_SIZE + 1 }, (_, i) =>
        withDuration(100 - i, 60 - i),
      );
      gameModel.findAll.mockResolvedValue(rows);

      const page = await service.findAll({ max_duration: 60 });

      expect(gameModel.findAll.mock.calls[0][0].order).toEqual([
        ['play_duration_minutes', 'DESC'],
        ['id', 'DESC'],
      ]);
      expect(whereOf()).toContainEqual({
        play_duration_minutes: { [Op.lte]: 60 },
      });
      const last = rows[GAMES_PAGE_SIZE - 1];
      expect(page.next_cursor).toBe(
        encodeCursor(
          { id: last.id, duration: last.play_duration_minutes },
          filtersHash({ max_duration: 60 }),
        ),
      );
    });

    it('continues after (duration, id) so equal durations are not skipped', async () => {
      gameModel.findAll.mockResolvedValue([]);
      const hash = filtersHash({ max_duration: 60 });
      await service.findAll({
        max_duration: 60,
        cursor: encodeCursor({ id: 7, duration: 45 }, hash),
      });

      expect(whereOf()).toContainEqual({
        [Op.or]: [
          { play_duration_minutes: { [Op.lt]: 45 } },
          { play_duration_minutes: 45, id: { [Op.lt]: 7 } },
        ],
      });
    });

    it('rejects a cursor without a duration', async () => {
      const cursor = encodeCursor({ id: 7 }, filtersHash({ max_duration: 60 }));
      await expect(
        service.findAll({ max_duration: 60, cursor }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('with sort', () => {
    it('sorts by rental price ASC, id ASC and carries the price in next_cursor', async () => {
      const rows = Array.from({ length: GAMES_PAGE_SIZE + 1 }, (_, i) => ({
        ...game(i + 1),
        rental_price_per_day: `${1000 + i * 100}.00`,
      }));
      gameModel.findAll.mockResolvedValue(rows);

      const page = await service.findAll({ sort: 'rent-asc' });

      expect(gameModel.findAll.mock.calls[0][0].order).toEqual([
        ['rental_price_per_day', 'ASC'],
        ['id', 'ASC'],
      ]);
      const last = rows[GAMES_PAGE_SIZE - 1];
      expect(page.next_cursor).toBe(
        encodeCursor({ id: last.id, value: last.rental_price_per_day }, filtersHash({ sort: 'rent-asc' })),
      );
    });

    it('continues after (price, id) in the sort direction', async () => {
      gameModel.findAll.mockResolvedValue([]);
      const hash = filtersHash({ sort: 'buy-desc' });
      await service.findAll({ sort: 'buy-desc', cursor: encodeCursor({ id: 9, value: '50000.00' }, hash) });

      expect(whereOf()).toContainEqual({
        [Op.or]: [
          { purchase_price: { [Op.lt]: '50000.00' } },
          { purchase_price: '50000.00', id: { [Op.lt]: 9 } },
        ],
      });
    });

    it('sorts by name A to Z', async () => {
      gameModel.findAll.mockResolvedValue([]);
      await service.findAll({ sort: 'name' });
      expect(gameModel.findAll.mock.calls[0][0].order).toEqual([['name', 'ASC'], ['id', 'ASC']]);
    });

    it('lets sort=newest override the duration order of max_duration', async () => {
      gameModel.findAll.mockResolvedValue([]);
      await service.findAll({ sort: 'newest', max_duration: 29 });
      expect(gameModel.findAll.mock.calls[0][0].order).toEqual([['id', 'DESC']]);
      expect(whereOf()).toContainEqual({ play_duration_minutes: { [Op.lte]: 29 } });
    });

    it('rejects a value cursor without a value', async () => {
      const cursor = encodeCursor({ id: 7 }, filtersHash({ sort: 'name' }));
      await expect(service.findAll({ sort: 'name', cursor })).rejects.toThrow(BadRequestException);
    });
  });

  describe('range filters', () => {
    it('maps player, age and duration ranges to conditions', async () => {
      gameModel.findAll.mockResolvedValue([]);
      await service.findAll({ min_players: 2, max_players: 4, min_age: 8, max_age: 11, min_duration: 30, max_duration: 60 });
      expect(whereOf()).toEqual(
        expect.arrayContaining([
          { max_players: { [Op.gte]: 2 } },
          { min_players: { [Op.lte]: 4 } },
          { min_age: { [Op.gte]: 8 } },
          { min_age: { [Op.lte]: 11 } },
          { play_duration_minutes: { [Op.gte]: 30 } },
          { play_duration_minutes: { [Op.lte]: 60 } },
        ]),
      );
    });

    it('rejects a range whose min is above its max', async () => {
      await expect(service.findAll({ min_players: 5, max_players: 4 })).rejects.toThrow(BadRequestException);
      await expect(service.findAll({ min_age: 12, max_age: 8 })).rejects.toThrow(BadRequestException);
      await expect(service.findAll({ min_duration: 61, max_duration: 60 })).rejects.toThrow(BadRequestException);
    });
  });
});
