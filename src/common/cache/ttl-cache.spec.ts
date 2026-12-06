import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from './ttl-cache.js';

describe('TtlCache', () => {
  it('serves the cached value until the TTL expires', async () => {
    let t = 0;
    const cache = new TtlCache<number>(1000, () => t);
    const loader = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2);

    expect(await cache.getOrLoad(loader)).toBe(1);
    t = 999;
    expect(await cache.getOrLoad(loader)).toBe(1);
    t = 1000;
    expect(await cache.getOrLoad(loader)).toBe(2);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('invalidate() forces the next read to reload', async () => {
    const cache = new TtlCache<number>(1000);
    const loader = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    await cache.getOrLoad(loader);
    cache.invalidate();
    expect(await cache.getOrLoad(loader)).toBe(2);
  });

  it('concurrent misses share one load', async () => {
    const cache = new TtlCache<number>(1000);
    const loader = vi.fn().mockResolvedValue(7);
    await Promise.all([cache.getOrLoad(loader), cache.getOrLoad(loader)]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('a load that started before invalidate() does not repopulate the cache', async () => {
    const cache = new TtlCache<string>(1000);
    let release!: (v: string) => void;
    const slow = new Promise<string>((r) => (release = r));
    const first = cache.getOrLoad(() => slow);
    cache.invalidate(); // a write committed while the read was in flight
    const fresh = vi.fn().mockResolvedValue('new');
    expect(await cache.getOrLoad(fresh)).toBe('new');
    release('old');
    await first;
    expect(await cache.getOrLoad(vi.fn().mockResolvedValue('x'))).toBe('new');
  });

  it('does not cache failures', async () => {
    const cache = new TtlCache<number>(1000);
    const loader = vi.fn().mockRejectedValueOnce(new Error('db')).mockResolvedValueOnce(3);
    await expect(cache.getOrLoad(loader)).rejects.toThrow('db');
    expect(await cache.getOrLoad(loader)).toBe(3);
  });

  it('ttl <= 0 disables caching', async () => {
    const cache = new TtlCache<number>(0);
    const loader = vi.fn().mockResolvedValue(1);
    await cache.getOrLoad(loader);
    await cache.getOrLoad(loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
