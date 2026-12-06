import { describe, expect, it, vi } from 'vitest';
import { RedisCacheService, type CacheRedisLike } from './redis-cache.service.js';

class FakeRedis implements CacheRedisLike {
  store = new Map<string, string>();
  failing = false;
  private check() {
    if (this.failing) throw new Error('redis down');
  }
  async get(k: string) { this.check(); return this.store.get(k) ?? null; }
  async set(k: string, v: string) { this.check(); this.store.set(k, v); return 'OK'; }
  async incr(k: string) { this.check(); const n = Number(this.store.get(k) ?? 0) + 1; this.store.set(k, String(n)); return n; }
  async quit() { return 'OK'; }
  disconnect() {}
}

describe('RedisCacheService', () => {
  it('without Redis (disabled) it just calls the loader', async () => {
    const cache = new RedisCacheService(null);
    const loader = vi.fn().mockResolvedValue(1);
    await cache.getOrLoad('k', loader);
    await cache.getOrLoad('k', loader);
    await cache.invalidate('k');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('serves the second read from Redis as JSON', async () => {
    const cache = new RedisCacheService(new FakeRedis());
    const loader = vi.fn().mockResolvedValue([{ id: 1, name: 'A' }]);
    expect(await cache.getOrLoad('k', loader)).toEqual([{ id: 1, name: 'A' }]);
    expect(await cache.getOrLoad('k', loader)).toEqual([{ id: 1, name: 'A' }]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('is shared between instances (another app instance sees the same cache and the same invalidation)', async () => {
    const redis = new FakeRedis();
    const a = new RedisCacheService(redis);
    const b = new RedisCacheService(redis);
    const loaderA = vi.fn().mockResolvedValue('old');
    const loaderB = vi.fn().mockResolvedValue('new');

    await a.getOrLoad('k', loaderA);
    expect(await b.getOrLoad('k', loaderB)).toBe('old'); // b hit a's entry
    await a.invalidate('k');
    expect(await b.getOrLoad('k', loaderB)).toBe('new'); // b sees a's invalidation
  });

  it('stores the TTL', async () => {
    const redis = new FakeRedis();
    const set = vi.spyOn(redis, 'set');
    await new RedisCacheService(redis).getOrLoad('k', async () => 1);
    expect(set).toHaveBeenCalledWith('kart-nard:cache:k:0', '1', 'PX', 600_000);
  });

  it('concurrent misses on one instance share one load', async () => {
    const cache = new RedisCacheService(new FakeRedis());
    const loader = vi.fn().mockResolvedValue(7);
    await Promise.all([cache.getOrLoad('k', loader), cache.getOrLoad('k', loader)]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('a read that started before a write cannot overwrite fresh data (version bump)', async () => {
    const cache = new RedisCacheService(new FakeRedis());
    let release!: (v: string) => void;
    const slow = new Promise<string>((r) => (release = r));
    const stale = cache.getOrLoad('k', () => slow);
    await Promise.resolve();
    await new Promise((r) => setImmediate(r)); // the slow read has fetched version 0

    await cache.invalidate('k'); // write committed while the read was in flight
    expect(await cache.getOrLoad('k', async () => 'new')).toBe('new');
    release('old');
    await stale;
    expect(await cache.getOrLoad('k', vi.fn().mockResolvedValue('x'))).toBe('new');
  });

  it('falls back to the loader when Redis fails on read', async () => {
    const redis = new FakeRedis();
    redis.failing = true;
    const loader = vi.fn().mockResolvedValue('db');
    expect(await new RedisCacheService(redis).getOrLoad('k', loader)).toBe('db');
  });

  it('a loader error is returned and not cached', async () => {
    const cache = new RedisCacheService(new FakeRedis());
    const loader = vi.fn().mockRejectedValueOnce(new Error('db')).mockResolvedValueOnce(3);
    await expect(cache.getOrLoad('k', loader)).rejects.toThrow('db');
    expect(await cache.getOrLoad('k', loader)).toBe(3);
  });

  it('when invalidation cannot reach Redis, this instance reads the database until a later invalidation works', async () => {
    const redis = new FakeRedis();
    const cache = new RedisCacheService(redis);
    const loader = vi.fn().mockResolvedValueOnce('v1').mockResolvedValueOnce('v2').mockResolvedValueOnce('v3');
    await cache.getOrLoad('k', loader); // cached v1

    redis.failing = true;
    await expect(cache.invalidate('k')).resolves.toBeUndefined(); // never throws
    redis.failing = false; // Redis is back, but still holds the old v1 entry
    expect(await cache.getOrLoad('k', loader)).toBe('v2'); // bypassed, fresh from the database
    expect(await cache.getOrLoad('k', loader)).toBe('v3');
  });
});
