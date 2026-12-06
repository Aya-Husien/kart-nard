/** Default lifetime of cached public lists (categories, cafes list). */
export const LIST_CACHE_TTL_MS = 10 * 60_000;

/** The unit-test runner has no invalidation signal for direct DB writes, so caching is off there. */
export const listCacheTtl = (): number =>
  process.env.NODE_ENV === 'test' ? 0 : LIST_CACHE_TTL_MS;

type Entry<T> = { value: Promise<T>; expiresAt: number };

/**
 * Tiny in-process TTL cache with explicit invalidation.
 *
 * - Concurrent misses share one loader call (no stampede).
 * - invalidate() drops everything, including loads already in flight, so a read that
 *   started before a write can never repopulate the cache with stale data.
 * - A failed load is never cached.
 * - ttlMs <= 0 disables caching.
 *
 * Per instance: with several app instances each one invalidates its own cache,
 * and the TTL bounds how long another instance can serve an old value.
 */
export class TtlCache<T> {
  private entry?: Entry<T>;

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  getOrLoad(loader: () => Promise<T>): Promise<T> {
    if (this.ttlMs <= 0) return loader();

    const current = this.entry;
    if (current && current.expiresAt > this.now()) return current.value;

    const entry: Entry<T> = {
      value: loader(),
      expiresAt: this.now() + this.ttlMs,
    };
    this.entry = entry;
    entry.value.catch(() => {
      if (this.entry === entry) this.entry = undefined;
    });
    return entry.value;
  }

  invalidate(): void {
    this.entry = undefined;
  }
}
