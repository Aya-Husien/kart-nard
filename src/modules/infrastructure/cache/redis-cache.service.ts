import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

export const CACHE_REDIS = Symbol('CACHE_REDIS');

/** Default lifetime of cached public lists. */
export const LIST_CACHE_TTL_MS = 10 * 60_000;

/** Names of cached values. Every writer of the underlying data must invalidate its name. */
export const CACHE_KEYS = {
  CATEGORIES: 'categories',
  CAFES_LIST: 'cafes-list',
} as const;

/** The small slice of ioredis the cache needs (so tests can pass a fake). */
export interface CacheRedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'PX', ttlMs: number): Promise<unknown>;
  incr(key: string): Promise<number>;
  quit(): Promise<unknown>;
  disconnect(): void;
}

const PREFIX = 'kart-nard:cache:';

/**
 * Shared Redis cache for rarely-changing public lists.
 *
 * Invalidation is a version bump: data lives under `<name>:<version>` and invalidate()
 * does INCR on `<name>:v`. A read that started before a write and finishes after it
 * stores its (stale) result under the OLD version, which nobody reads again, so a
 * stale value can never overwrite fresh data. Old versions expire by TTL.
 *
 * Redis is an optimisation, never a dependency: any Redis error or timeout falls back
 * to the loader (the database). If an invalidation cannot reach Redis, this instance
 * bypasses the cache for that name for one TTL so it never serves its own stale data.
 */
@Injectable()
export class RedisCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheService.name);
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly bypassUntil = new Map<string, number>();
  private lastWarnAt = 0;

  constructor(@Inject(CACHE_REDIS) private readonly redis: CacheRedisLike | null) {}

  async onModuleDestroy(): Promise<void> {
    if (!this.redis) return;
    // quit() needs a live connection; disconnect() also stops reconnect attempts when Redis is down.
    await this.redis.quit().catch(() => undefined);
    this.redis.disconnect();
  }

  getOrLoad<T>(name: string, loader: () => Promise<T>, ttlMs = LIST_CACHE_TTL_MS): Promise<T> {
    const redis = this.redis;
    if (!redis || (this.bypassUntil.get(name) ?? 0) > Date.now()) return loader();

    // Concurrent misses on this instance share one load.
    const running = this.inFlight.get(name) as Promise<T> | undefined;
    if (running) return running;

    const promise = this.load(redis, name, loader, ttlMs).finally(() => {
      if (this.inFlight.get(name) === promise) this.inFlight.delete(name);
    });
    this.inFlight.set(name, promise);
    return promise;
  }

  /** Never throws. Await it after the write has committed. */
  async invalidate(name: string): Promise<void> {
    this.inFlight.delete(name); // reads after this point must not join an older load
    if (!this.redis) return;
    try {
      await this.redis.incr(this.versionKey(name));
      this.bypassUntil.delete(name);
    } catch (error) {
      this.bypassUntil.set(name, Date.now() + LIST_CACHE_TTL_MS);
      this.warn(`Cache invalidation for "${name}" failed; reading from the database. ${this.message(error)}`);
    }
  }

  private async load<T>(redis: CacheRedisLike, name: string, loader: () => Promise<T>, ttlMs: number): Promise<T> {
    let version: string;
    try {
      version = (await redis.get(this.versionKey(name))) ?? '0';
      const hit = await redis.get(this.dataKey(name, version));
      if (hit !== null) return JSON.parse(hit) as T;
    } catch (error) {
      this.warn(`Cache read for "${name}" failed; reading from the database. ${this.message(error)}`);
      return loader();
    }

    const value = await loader();
    try {
      await redis.set(this.dataKey(name, version), JSON.stringify(value), 'PX', ttlMs);
    } catch (error) {
      this.warn(`Cache write for "${name}" failed. ${this.message(error)}`);
    }
    return value;
  }

  /** At most one warning per minute, so a Redis outage does not flood the logs. */
  private warn(text: string): void {
    const now = Date.now();
    if (now - this.lastWarnAt < 60_000) return;
    this.lastWarnAt = now;
    this.logger.warn(text);
  }

  private versionKey(name: string): string {
    return `${PREFIX}${name}:v`;
  }

  private dataKey(name: string, version: string): string {
    return `${PREFIX}${name}:${version}`;
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
