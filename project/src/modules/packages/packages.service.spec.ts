import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PackagesService } from './packages.service.js';

const row = (over: Record<string, unknown> = {}) => ({
  id: 1,
  name: 'مولعينا',
  kind: 'B2C',
  games_per_week: 2,
  max_c_games: 1,
  monthly_price: '35.00',
  status: 'ACTIVE',
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

describe('PackagesService.findAll', () => {
  let packageModel: { findAll: any };
  let service: PackagesService;

  beforeEach(() => {
    packageModel = { findAll: vi.fn().mockResolvedValue([]) };
    service = new PackagesService(packageModel as any);
  });

  it('lists ACTIVE packages only, in a stable order', async () => {
    await service.findAll({});

    const opts = packageModel.findAll.mock.calls[0][0];
    expect(opts.where).toEqual({ status: 'ACTIVE' });
    expect(opts.order).toEqual([['kind', 'ASC'], ['games_per_week', 'ASC'], ['id', 'ASC']]);
  });

  it('adds the kind filter when provided', async () => {
    await service.findAll({ kind: 'B2B' });

    expect(packageModel.findAll.mock.calls[0][0].where).toEqual({ status: 'ACTIVE', kind: 'B2B' });
  });

  it('returns an empty array when nothing matches', async () => {
    await expect(service.findAll({ kind: 'B2B' })).resolves.toEqual([]);
  });

  it('exposes only the public fields (no status or timestamps) and keeps the price as a string', async () => {
    packageModel.findAll.mockResolvedValue([row()]);

    const [dto] = await service.findAll({});

    expect(dto).toEqual({
      id: 1,
      name: 'مولعينا',
      kind: 'B2C',
      games_per_week: 2,
      max_c_games: 1,
      monthly_price: '35.00',
    });
  });

  it('propagates database errors instead of swallowing them', async () => {
    packageModel.findAll.mockRejectedValue(new Error('db down'));

    await expect(service.findAll({})).rejects.toThrow('db down');
  });
});
