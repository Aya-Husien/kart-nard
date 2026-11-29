import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { MediaStorageService } from './media-storage.service.js';

describe('MediaStorageService', () => {
  let dir: string;
  let service: MediaStorageService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'media-'));
    process.env.UPLOADS_DIR = dir;
    service = new MediaStorageService();
  });

  it('saves under folder with a uuid name and returns relative path', async () => {
    const rel = await service.save('game', 'png', Buffer.from('x'));
    expect(rel).toMatch(/^game\/[0-9a-f-]{36}\.png$/);
    expect((await readFile(join(dir, rel))).toString()).toBe('x');
  });

  it('delete removes the file and is idempotent', async () => {
    const rel = await service.save('game', 'png', Buffer.from('x'));
    await service.delete(rel);
    await expect(stat(join(dir, rel))).rejects.toThrow();
    await expect(service.delete(rel)).resolves.toBeUndefined();
  });

  it('rejects path traversal', async () => {
    await expect(service.delete('../../etc/passwd')).rejects.toThrow('Invalid media path');
  });
});