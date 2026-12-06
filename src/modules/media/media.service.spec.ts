import { NotFoundException } from '@nestjs/common';
import { UniqueConstraintError } from 'sequelize';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaService } from './media.service.js';

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)]);
const pdf = Buffer.from('%PDF-1.7');
const file = (buffer: Buffer, name = 'a') => ({ originalname: name, buffer });
const one = (f = file(png), primaryIndex?: number) => ({ ownerType: 'GAME' as const, ownerId: 7, files: [f], primaryIndex });

describe('MediaService', () => {
  const tx = { id: 'tx' };
  const model = { create: vi.fn(), update: vi.fn(), findOne: vi.fn(), findAll: vi.fn(), count: vi.fn() };
  const sequelize = { transaction: vi.fn() };
  const storage = { save: vi.fn(), delete: vi.fn() };
  let service: MediaService;

  beforeEach(() => {
    vi.resetAllMocks();
    storage.save.mockResolvedValue('game/u.png');
    storage.delete.mockResolvedValue(undefined);
    sequelize.transaction.mockImplementation(async (cb) => cb(tx));
    model.update.mockResolvedValue([1]);
    model.create.mockImplementation(async (v) => ({ id: 1, ...v }));
    model.count.mockResolvedValue(0);
    service = new MediaService(model as never, sequelize as never, storage as never);
  });

  it('stores file then row with detected type (non-primary: no demote)', async () => {
    const res = await service.attachMany(one());
    expect(res.saved).toHaveLength(1);
    expect(storage.save).toHaveBeenCalledWith('game/7', 'png', png);
    expect(model.create).toHaveBeenCalledWith(
      { owner_type: 'GAME', owner_id: 7, media_url: 'game/u.png', media_type: 'IMAGE', is_primary: false },
      { transaction: tx },
    );
    expect(model.update).not.toHaveBeenCalled();
  });

  it('new primary demotes the old one first, in the same transaction, without deleting it', async () => {
    await service.attachMany(one(file(png), 0));
    expect(model.update).toHaveBeenCalledWith(
      { is_primary: false },
      { where: { owner_type: 'GAME', owner_id: 7, is_primary: true }, transaction: tx },
    );
    expect(model.update.mock.invocationCallOrder[0]).toBeLessThan(model.create.mock.invocationCallOrder[0]);
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it('maps a concurrent primary race to PRIMARY_CONFLICT and cleans the file', async () => {
    model.create.mockRejectedValue(new UniqueConstraintError({}));
    const res = await service.attachMany(one(file(png), 0));
    expect(res.failed[0]).toMatchObject({ code: 'PRIMARY_CONFLICT' });
    expect(storage.delete).toHaveBeenCalledWith('game/u.png');
  });

 it('rejects invalid primary before touching disk or changing the old primary', async () => {
  await expect(
    service.attachMany(one(file(pdf), 0)),
  ).rejects.toMatchObject({
    response: {
      code: 'PRIMARY_MUST_BE_IMAGE',
    },
  });

  expect(model.update).not.toHaveBeenCalled();
  expect(model.create).not.toHaveBeenCalled();
  expect(storage.save).not.toHaveBeenCalled();
});

  it('rejects unsupported content without touching disk', async () => {
    const res = await service.attachMany(one(file(Buffer.from('nope'))));
    expect(res.failed[0]).toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
    expect(storage.save).not.toHaveBeenCalled();
  });

  it('deletes the written file when the INSERT fails and hides internals', async () => {
    model.create.mockRejectedValue(new Error('secret sql detail'));
    const res = await service.attachMany(one());
    expect(storage.delete).toHaveBeenCalledWith('game/u.png');
    expect(res.failed[0]).toMatchObject({ code: 'MEDIA_SAVE_FAILED', message: 'Could not save file' });
  });

  it('reports failures per file and marks only primaryIndex primary', async () => {
    const res = await service.attachMany({
      ownerType: 'GAME', ownerId: 7, primaryIndex: 0,
      files: [file(png, 'ok.png'), file(Buffer.from('bad'), 'bad.bin')],
    });
    expect(res.saved).toHaveLength(1);
    expect(res.failed).toEqual([expect.objectContaining({ filename: 'bad.bin', code: 'UNSUPPORTED_MEDIA_TYPE' })]);
    expect(model.create).toHaveBeenCalledWith(expect.objectContaining({ is_primary: true }), { transaction: tx });
  });

  it.each([3, -1, 1.5])('rejects primary_index %s before doing any work', async (idx) => {
    await expect(service.attachMany(one(file(png), idx))).rejects.toMatchObject({
      response: { code: 'VALIDATION_FAILED', details: [{ field: 'primary_index' }] },
    });
    expect(storage.save).not.toHaveBeenCalled();
  });

  it('rejects primary_index when no files were sent', () => {
    expect(() => service.assertPrimaryIndex(0, 0)).toThrow();
    expect(() => service.assertPrimaryIndex(undefined, 0)).not.toThrow();
  });

  it('remove scopes by owner, 404 when missing', async () => {
    model.findOne.mockResolvedValue(null);
    await expect(service.remove('GAME', 5, 99)).rejects.toBeInstanceOf(NotFoundException);
    expect(model.findOne).toHaveBeenCalledWith({ where: { id: 99, owner_type: 'GAME', owner_id: 5 } });
  });

  it('remove deletes row then file when no other row uses it', async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    model.findOne.mockResolvedValue({ media_url: 'game/u.png', destroy });
    await service.remove('GAME', 5, 1);
    expect(destroy).toHaveBeenCalled();
    expect(model.count).toHaveBeenCalledWith({ where: { media_url: 'game/u.png' } });
    expect(destroy.mock.invocationCallOrder[0]).toBeLessThan(model.count.mock.invocationCallOrder[0]);
    expect(storage.delete).toHaveBeenCalledWith('game/u.png');
  });

  it('remove keeps a file that another media row still uses', async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    model.findOne.mockResolvedValue({ media_url: 'game/shared.png', destroy });
    model.count.mockResolvedValue(2);
    await service.remove('GAME', 5, 1);
    expect(destroy).toHaveBeenCalled();
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it('remove keeps the file when the usage check fails', async () => {
    model.findOne.mockResolvedValue({ media_url: 'game/u.png', destroy: vi.fn().mockResolvedValue(undefined) });
    model.count.mockRejectedValue(new Error('db down'));
    await expect(service.remove('GAME', 5, 1)).resolves.toBeUndefined();
    expect(storage.delete).not.toHaveBeenCalled();
  });

  describe('removeInTransaction', () => {
    const run = async (usedBy: number) => {
      const hooks: (() => Promise<void>)[] = [];
      const trx = { LOCK: { UPDATE: 'UPDATE' }, afterCommit: (fn: () => Promise<void>) => hooks.push(fn) };
      const destroy = vi.fn().mockResolvedValue(undefined);
      model.findOne.mockResolvedValue({ media_url: 'cafe/p.png', destroy });
      model.count.mockResolvedValue(usedBy);
      await service.removeInTransaction('CAFE', 3, 8, trx as never);
      expect(destroy).toHaveBeenCalledWith({ transaction: trx });
      expect(storage.delete).not.toHaveBeenCalled(); // nothing on disk before commit
      for (const hook of hooks) await hook();
    };

    it('deletes the file after commit when it is no longer used', async () => {
      await run(0);
      expect(model.count).toHaveBeenCalledWith({ where: { media_url: 'cafe/p.png' } });
      expect(storage.delete).toHaveBeenCalledWith('cafe/p.png');
    });

    it('keeps the file after commit when another row shares it', async () => {
      await run(1);
      expect(storage.delete).not.toHaveBeenCalled();
    });
  });
    describe('findByOwners', () => {
    it('returns an empty map without querying when ids are empty', async () => {
      const out = await service.findByOwners('GAME', []);
      expect(out.size).toBe(0);
      expect(model.findAll).not.toHaveBeenCalled();
    });

    it('groups rows by owner_id keeping the returned order', async () => {
      model.findAll.mockResolvedValue([
        { id: 5, owner_id: 1, is_primary: true },
        { id: 2, owner_id: 1, is_primary: false },
        { id: 9, owner_id: 2, is_primary: true },
      ]);
      const out = await service.findByOwners('GAME', [1, 2]);
      expect(out.get(1)?.map((m) => m.id)).toEqual([5, 2]);
      expect(out.get(2)?.map((m) => m.id)).toEqual([9]);
      expect(out.get(3)).toBeUndefined();
    });

    it('queries once, primary first, without is_primary filter by default', async () => {
      model.findAll.mockResolvedValue([]);
      await service.findByOwners('GAME', [1, 2]);
      expect(model.findAll).toHaveBeenCalledTimes(1);
      const arg = model.findAll.mock.calls[0][0];
      expect(arg.where).toEqual({ owner_type: 'GAME', owner_id: [1, 2] });
      expect(arg.order).toEqual([['is_primary', 'DESC'], ['id', 'ASC']]);
    });

    it('adds the is_primary filter with primaryOnly', async () => {
      model.findAll.mockResolvedValue([]);
      await service.findByOwners('GAME', [1], { primaryOnly: true });
      expect(model.findAll.mock.calls[0][0].where).toEqual({
        owner_type: 'GAME',
        owner_id: [1],
        is_primary: true,
      });
    });

    it('rejects unsupported owner types before querying', async () => {
      await expect(service.findByOwners('USER' as never, [1])).rejects.toMatchObject({
        response: { code: 'INVALID_OWNER_TYPE' },
      });
      expect(model.findAll).not.toHaveBeenCalled();
    });
  });
});

