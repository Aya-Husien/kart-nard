import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/sequelize';
import { Category } from './category.model.js';
import { CategoriesService } from './categories.service.js';
import { RedisCacheService } from '../infrastructure/cache/redis-cache.service.js';

const passthrough = { getOrLoad: (_k: string, load: () => Promise<unknown>) => load(), invalidate: async () => undefined };
/** In-memory stand-in with the same contract as the Redis cache. */
const statefulCache = () => {
  const m = new Map<string, unknown>();
  return {
    getOrLoad: async (k: string, load: () => Promise<unknown>) => (m.has(k) ? m.get(k) : (m.set(k, await load()), m.get(k))),
    invalidate: async (k: string) => void m.delete(k),
  };
};

describe('CategoriesService', () => {
  let service: CategoriesService;
  const model = {
    findAll: vi.fn(),
    findByPk: vi.fn(),
    create: vi.fn(),
    destroy: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    const mod = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: getModelToken(Category), useValue: model },
        { provide: RedisCacheService, useValue: passthrough },
      ],
    }).compile();
    service = mod.get(CategoriesService);
  });

  it('findAll sorts by name', async () => {
    model.findAll.mockResolvedValue([]);
    await service.findAll();
    expect(model.findAll).toHaveBeenCalledWith({ order: [['name', 'ASC']] });
  });

  it('findOne throws CATEGORY_NOT_FOUND when missing', async () => {
    model.findByPk.mockResolvedValue(null);
    await expect(service.findOne(9)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('update applies dto on the found category', async () => {
    const update = vi.fn().mockResolvedValue({ id: 1, name: 'B' });
    model.findByPk.mockResolvedValue({ update });
    await service.update(1, { name: 'B' });
    expect(update).toHaveBeenCalledWith({ name: 'B' });
  });

  it('update throws 404 when missing', async () => {
    model.findByPk.mockResolvedValue(null);
    await expect(service.update(9, { name: 'B' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('remove resolves when a row was deleted', async () => {
    model.destroy.mockResolvedValue(1);
    await expect(service.remove(1)).resolves.toBeUndefined();
  });

  it('remove throws 404 when nothing was deleted', async () => {
    model.destroy.mockResolvedValue(0);
    await expect(service.remove(9)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('CategoriesService list cache', () => {
  const model = { findAll: vi.fn(), findByPk: vi.fn(), create: vi.fn(), destroy: vi.fn() };
  let service: CategoriesService;

  beforeEach(() => {
    vi.resetAllMocks();
    service = new CategoriesService(model as any, statefulCache() as any);
    model.findAll.mockResolvedValue([]);
  });
  it('serves the second findAll from cache', async () => {
    await service.findAll();
    await service.findAll();
    expect(model.findAll).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['create', (s: CategoriesService) => s.create({ name: 'A' } as any)],
    ['update', (s: CategoriesService) => s.update(1, { name: 'B' } as any)],
    ['remove', (s: CategoriesService) => s.remove(1)],
  ])('%s clears the cache', async (_name, write) => {
    model.create.mockResolvedValue({ id: 1 });
    model.findByPk.mockResolvedValue({ update: vi.fn().mockResolvedValue({ id: 1 }) });
    model.destroy.mockResolvedValue(1);

    await service.findAll();
    await service.findAll();
    expect(model.findAll).toHaveBeenCalledTimes(1);
    await write(service);
    await service.findAll();
    expect(model.findAll).toHaveBeenCalledTimes(2);
  });

  it('a failed write keeps the cache', async () => {
    model.destroy.mockResolvedValue(0);
    await service.findAll();
    await expect(service.remove(9)).rejects.toBeInstanceOf(NotFoundException);
    await service.findAll();
    expect(model.findAll).toHaveBeenCalledTimes(1);
  });
});
