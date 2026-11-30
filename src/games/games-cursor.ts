import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';

/**
 * Where the previous page ended. `id` is always set. `duration` is set only when
 * the list is sorted by play duration (the max_duration filter is used).
 */
export interface CursorPosition {
  id: number;
  duration?: number;
}

/**
 * Opaque cursor for GET /games: the last game's position plus a hash of the
 * filters the page was fetched with, so it cannot be reused after they change.
 */
interface CursorPayload {
  id: number;
  d?: number;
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
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

/**
 * Returns where the previous page ended, or throws 400 INVALID_CURSOR.
 * `byDuration` says whether the current sort needs the duration in the cursor.
 */
export function decodeCursor(
  cursor: string,
  expectedHash: string,
  byDuration: boolean,
): CursorPosition {
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  const { id, d, f } = (payload ?? {}) as Partial<CursorPayload>;
  if (!isPositiveInt(id) || f !== expectedHash) throw invalid();
  if (!byDuration) return { id };
  if (!isPositiveInt(d)) throw invalid();
  return { id, duration: d };
}
