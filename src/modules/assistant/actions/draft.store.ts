import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { CreateOrderDto } from '../../orders/dto/create-order.dto.js';
import type { OrderSummary } from './order-summary.js';

export const ASSISTANT_REDIS = Symbol('ASSISTANT_REDIS');
export const DRAFT_TTL_SECONDS = 600;

// Compare-and-set: overwrite the stored draft only if it is still the one the customer saw.
const REPLACE_SCRIPT = `
local cur = redis.call('GET', KEYS[1])
if not cur then return 0 end
if cjson.decode(cur).draft_id ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3]))
return 1`;

/** The small slice of ioredis the store needs (so tests can pass a fake). */
export interface RedisLike {
  /** `set(key, value, 'EX', seconds)` or, to refuse overwriting, `set(key, value, 'EX', seconds, 'NX')` (resolves null when the key exists). */
  set(key: string, value: string, mode: 'EX', seconds: number, nx?: 'NX'): Promise<unknown>;
  ttl(key: string): Promise<number>;
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<unknown>;
  multi(): { get(key: string): unknown; del(key: string): unknown; exec(): Promise<[Error | null, unknown][] | null> };
  quit?(): Promise<unknown>;
}

export interface OrderDraft {
  draft_id: string;
  order: CreateOrderDto;
  summary: OrderSummary;
}

/** The store could not reach Redis. The caller shows a friendly "try again" message. */
export class DraftStoreUnavailable extends Error {}

/**
 * One pending order draft per customer, kept in Redis for 10 minutes. The key contains the
 * user id from the session, so a draft can never be read or confirmed by someone else.
 */
@Injectable()
export class DraftStore implements OnModuleDestroy {
  private readonly logger = new Logger(DraftStore.name);

  constructor(@Inject(ASSISTANT_REDIS) private readonly redis: RedisLike) {}

  private key(userId: number): string {
    return `assistant:order-draft:${userId}`;
  }

  /**
   * Saves a new draft only if the customer has no pending one (one draft per customer).
   * Returns null when another draft is already waiting for confirmation.
   */
  async save(userId: number, order: CreateOrderDto, summary: OrderSummary): Promise<OrderDraft | null> {
    const draft: OrderDraft = { draft_id: randomUUID(), order, summary };
    try {
      const saved = await this.redis.set(this.key(userId), JSON.stringify(draft), 'EX', DRAFT_TTL_SECONDS, 'NX');
      return saved ? draft : null;
    } catch (error) {
      return this.fail('save', error);
    }
  }

  /**
   * Replaces the pending draft `expectedDraftId` with a new one (the customer asked to change it).
   * Returns null when that draft is gone or was already replaced (confirmed, cancelled, expired).
   */
  async replace(userId: number, expectedDraftId: string, order: CreateOrderDto, summary: OrderSummary): Promise<OrderDraft | null> {
    const draft: OrderDraft = { draft_id: randomUUID(), order, summary };
    try {
      const done = await this.redis.eval(REPLACE_SCRIPT, 1, this.key(userId), expectedDraftId, JSON.stringify(draft), DRAFT_TTL_SECONDS);
      return Number(done) === 1 ? draft : null;
    } catch (error) {
      return this.fail('replace', error);
    }
  }

  /** The customer's pending draft (if any) and how many seconds it still has. */
  async peek(userId: number): Promise<{ draft: OrderDraft; expires_in_seconds: number } | null> {
    try {
      const key = this.key(userId);
      const draft = this.parse(await this.redis.get(key));
      if (!draft) return null;
      const ttl = await this.redis.ttl(key);
      return { draft, expires_in_seconds: ttl > 0 ? ttl : DRAFT_TTL_SECONDS };
    } catch (error) {
      return this.fail('peek', error);
    }
  }

  /**
   * Atomically reads and removes the draft if (and only if) it is the one named by `draftId`.
   * Returns null when it expired, was replaced, or never existed. A draft is used at most once.
   */
  async take(userId: number, draftId: string): Promise<OrderDraft | null> {
    const key = this.key(userId);
    try {
      // Cheap check first so a wrong id never deletes the customer's real draft.
      const peek = this.parse(await this.redis.get(key));
      if (!peek || peek.draft_id !== draftId) return null;
      // MULTI makes "read + delete" one step, so a double click cannot confirm twice.
      const taken = this.parse(await this.consume(key));
      if (taken && taken.draft_id !== draftId) {
        await this.restore(userId, taken); // replaced between the two steps: give it back
        return null;
      }
      return taken;
    } catch (error) {
      return this.fail('take', error);
    }
  }

  private async consume(key: string): Promise<string | null> {
    const tx = this.redis.multi();
    tx.get(key);
    tx.del(key);
    const result = await tx.exec();
    const first = result?.[0];
    if (!first || first[0]) throw first?.[0] ?? new Error('empty transaction');
    return (first[1] as string | null) ?? null;
  }

  /** Puts a taken draft back (used when confirming failed for a reason that is not the customer's fault). */
  async restore(userId: number, draft: OrderDraft): Promise<void> {
    try {
      await this.redis.set(this.key(userId), JSON.stringify(draft), 'EX', DRAFT_TTL_SECONDS);
    } catch {
      /* the customer will simply ask again */
    }
  }

  async discard(userId: number, draftId: string): Promise<boolean> {
    try {
      const draft = this.parse(await this.redis.get(this.key(userId)));
      if (!draft || draft.draft_id !== draftId) return false;
      await this.redis.del(this.key(userId));
      return true;
    } catch (error) {
      return this.fail('discard', error);
    }
  }

  private parse(raw: string | null): OrderDraft | null {
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as OrderDraft;
      return value && typeof value.draft_id === 'string' ? value : null;
    } catch {
      return null;
    }
  }

  private fail(op: string, error: unknown): never {
    this.logger.warn(`Draft store ${op} failed: ${(error as Error)?.message ?? 'unknown'}`);
    throw new DraftStoreUnavailable();
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit?.().catch(() => undefined);
  }
}
