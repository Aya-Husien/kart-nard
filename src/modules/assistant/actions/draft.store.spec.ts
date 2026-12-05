import { describe, expect, it } from 'vitest';
import { DraftStore, DraftStoreUnavailable, type RedisLike } from './draft.store.js';

function fakeRedis(): RedisLike & { data: Map<string, string>; down: boolean; ttls: Map<string, number> } {
  const data = new Map<string, string>();
  const ttls = new Map<string, number>();
  const r = {
    data, ttls, down: false,
    async set(k: string, v: string, _m: 'EX', s: number, nx?: 'NX') {
      if (r.down) throw new Error('down');
      if (nx && data.has(k)) return null;
      data.set(k, v); ttls.set(k, s); return 'OK';
    },
    async ttl(k: string) { return ttls.get(k) ?? -2; },
    async get(k: string) { if (r.down) throw new Error('down'); return data.get(k) ?? null; },
    async del(k: string) { data.delete(k); },
    multi() {
      const ops: (() => unknown)[] = [];
      const tx = {
        get: (k: string) => { ops.push(() => data.get(k) ?? null); return tx; },
        del: (k: string) => { ops.push(() => data.delete(k)); return tx; },
        exec: async () => ops.map((op) => [null, op()] as [Error | null, unknown]),
      };
      return tx;
    },
  };
  return r;
}

const order = { order_type: 'RENTAL', address: 'x', items: [] } as never;
const summary = { total: '1.00' } as never;

describe('DraftStore', () => {
  it('keeps one draft per user for 10 minutes and returns it once', async () => {
    const redis = fakeRedis();
    const store = new DraftStore(redis);
    const draft = await store.save(7, order, summary);
    expect(redis.ttls.get('assistant:order-draft:7')).toBe(600);
    expect((await store.take(7, draft!.draft_id))?.draft_id).toBe(draft!.draft_id);
    expect(await store.take(7, draft!.draft_id)).toBeNull(); // second click / replay
  });

  it('never lets another user take a draft, and a wrong id does not delete it', async () => {
    const store = new DraftStore(fakeRedis());
    const draft = await store.save(7, order, summary);
    expect(await store.take(8, draft!.draft_id)).toBeNull();
    expect(await store.take(7, 'wrong')).toBeNull();
    expect((await store.take(7, draft!.draft_id))?.draft_id).toBe(draft!.draft_id);
  });

  it('refuses a second draft while one is pending, then allows it once the first is used', async () => {
    const store = new DraftStore(fakeRedis());
    const first = await store.save(7, order, summary);
    expect(await store.save(7, order, summary)).toBeNull();
    expect((await store.take(7, first!.draft_id))?.draft_id).toBe(first!.draft_id);
    expect(await store.save(7, order, summary)).not.toBeNull();
  });

  it('lets another customer have their own draft at the same time', async () => {
    const store = new DraftStore(fakeRedis());
    expect(await store.save(7, order, summary)).not.toBeNull();
    expect(await store.save(8, order, summary)).not.toBeNull();
  });

  it('peek shows the waiting draft and its remaining time without consuming it', async () => {
    const store = new DraftStore(fakeRedis());
    expect(await store.peek(7)).toBeNull();
    const draft = await store.save(7, order, summary);
    expect(await store.peek(7)).toMatchObject({ draft: { draft_id: draft!.draft_id }, expires_in_seconds: 600 });
    expect(await store.take(7, draft!.draft_id)).not.toBeNull();
  });

  it('discards only the matching draft', async () => {
    const store = new DraftStore(fakeRedis());
    const draft = await store.save(7, order, summary);
    expect(await store.discard(7, 'nope')).toBe(false);
    expect(await store.discard(7, draft!.draft_id)).toBe(true);
    expect(await store.take(7, draft!.draft_id)).toBeNull();
  });

  it('turns a Redis outage into DraftStoreUnavailable', async () => {
    const redis = fakeRedis();
    const store = new DraftStore(redis);
    redis.down = true;
    await expect(store.save(7, order, summary)).rejects.toBeInstanceOf(DraftStoreUnavailable);
    await expect(store.take(7, 'x')).rejects.toBeInstanceOf(DraftStoreUnavailable);
    await expect(store.peek(7)).rejects.toBeInstanceOf(DraftStoreUnavailable);
  });
});
