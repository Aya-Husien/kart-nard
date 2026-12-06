import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';

/**
 * Where the previous page ended. `id` is always set. `duration` is set only when
 * the list is sorted by play duration (the max_duration filter without `sort`).
 * `value` is the last row's sort value for the `sort` orders (price or name).
 */
export interface CursorPosition {
  id: number;
  duration?: number;
  value?: string;
}

/** What the current sort needs from a cursor besides the id. */
export type CursorKind = 'id' | 'duration' | 'value';

/**
 * Opaque cursor for GET /games: the last game's position plus a hash of the
 * filters the page was fetched with, so it cannot be reused after they change.
 */
interface CursorPayload {
  id: number;
  d?: number;
  v?: string;
  f: string;
}

const invalid = () =>
  new BadRequestException({
    code: 'INVALID_CURSOR',
    message:
      'Cursor is invalid or does not match the current filters; restart from the first page',
  });

const isPositiveInt = (v: unknown): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 1;

/** Stable hash of the filter values; key order and undefined values do not matter. */
export function filtersHash(filters: Record<string, unknown>): string {
  const entries = Object.entries(filters)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256')
    .update(JSON.stringify(entries))
    .digest('base64url')
    .slice(0, 16);
}

export function encodeCursor(position: CursorPosition, hash: string): string {
  const payload: CursorPayload = { id: position.id, f: hash };
  if (position.duration !== undefined) payload.d = position.duration;
  if (position.value !== undefined) payload.v = position.value;
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

/**
 * Returns where the previous page ended, or throws 400 INVALID_CURSOR.
 * `kind` says what the current sort needs in the cursor besides the id.
 */
export function decodeCursor(
  cursor: string,
  expectedHash: string,
  kind: CursorKind,
): CursorPosition {
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  const { id, d, v, f } = (payload ?? {}) as Partial<CursorPayload>;
  if (!isPositiveInt(id) || f !== expectedHash) throw invalid();
  if (kind === 'id') return { id };
  if (kind === 'value') {
    if (typeof v !== 'string' || v.length > 200) throw invalid();
    return { id, value: v };
  }
  if (!isPositiveInt(d)) throw invalid();
  return { id, duration: d };
}
