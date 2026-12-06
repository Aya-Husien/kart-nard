import { QueryTypes } from 'sequelize';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CafeReservationsRepository } from './cafe-reservations.repository.js';
import { CafeReservationsService } from './cafe-reservations.service.js';
import type { MyCafeReservationRow } from './dto/my-cafe-reservation.dto.js';

const row = (over: Partial<MyCafeReservationRow> = {}): MyCafeReservationRow => ({
  id: 12,
  cafe_id: 3,
  cafe_name: 'Dice Corner',
  cafe_address: 'Damascus, Al-Mazzeh',
  game_id: 30,
  game_name: 'Catan',
  game_image_path: 'game/30/a.png',
  date: '2026-12-06',
  start_time: '18:00',
  end_time: '21:00',
  players_count: 4,
  customer_name: 'Sami',
  customer_phone: '0999999999',
  status: 'CONFIRMED',
  created_at: new Date('2026-12-05T10:15:00Z'),
  ...over,
});

describe('CafeReservationsService.findMine', () => {
  const repository = { findByUser: vi.fn() };
  let service: CafeReservationsService;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('MEDIA_BASE_URL', 'https://api.example.test/uploads/');
    service = new CafeReservationsService({} as never, repository as never, {} as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('maps rows to the exact snake_case contract, keeping the repository order', async () => {
    repository.findByUser.mockResolvedValue([
      row(),
      row({ id: 9, status: 'CANCELLED', game_image_path: null, cafe_address: null, created_at: '2026-12-01T08:00:00.000Z' }),
    ]);

    const out = await service.findMine(7);

    expect(repository.findByUser).toHaveBeenCalledWith(7);
    expect(out).toEqual([
      {
        id: 12,
        cafe_id: 3,
        cafe_name: 'Dice Corner',
        cafe_address: 'Damascus, Al-Mazzeh',
        game_id: 30,
        game_name: 'Catan',
        game_image_url: 'https://api.example.test/uploads/game/30/a.png',
        date: '2026-12-06',
        start_time: '18:00',
        end_time: '21:00',
        players_count: 4,
        customer_name: 'Sami',
        customer_phone: '0999999999',
        status: 'CONFIRMED',
        created_at: '2026-12-05T10:15:00.000Z',
      },
      expect.objectContaining({ id: 9, status: 'CANCELLED', game_image_url: null, cafe_address: null, created_at: '2026-12-01T08:00:00.000Z' }),
    ]);
    expect(Object.keys(out[0]).sort()).toEqual(
      [
        'cafe_address', 'cafe_id', 'cafe_name', 'created_at', 'customer_name', 'customer_phone', 'date',
        'end_time', 'game_id', 'game_image_url', 'game_name', 'id', 'players_count', 'start_time', 'status',
      ],
    );
  });

  it('returns an empty array when the customer has no reservations', async () => {
    repository.findByUser.mockResolvedValue([]);
    await expect(service.findMine(7)).resolves.toEqual([]);
  });
});

describe('CafeReservationsRepository.findByUser', () => {
  it('reads only this user, newest booking first, in cafe local time', async () => {
    const db = { query: vi.fn().mockResolvedValue([row()]) };
    const repository = new CafeReservationsRepository(db as never, {} as never, {} as never, {} as never, {} as never);

    const rows = await repository.findByUser(7);

    expect(rows).toEqual([row()]);
    const [sql, options] = db.query.mock.calls[0];
    expect(options).toEqual({
      replacements: { userId: 7, limit: 100, timeZone: 'Asia/Damascus' },
      type: QueryTypes.SELECT,
    });
    expect(sql).toMatch(/WHERE r\.user_id = :userId/);
    expect(sql).toMatch(/JOIN cafe_games cg ON cg\.id = r\.cafe_game_id/);
    expect(sql).toMatch(/ORDER BY r\.starts_at DESC, r\.id DESC/);
    expect(sql).toMatch(/owner_type = 'GAME'[\s\S]*is_primary = true/);
    for (const column of ['date', 'start_time', 'end_time', 'cafe_name', 'cafe_address', 'game_name', 'game_image_path']) {
      expect(sql).toContain(`AS ${column}`);
    }
  });
});
