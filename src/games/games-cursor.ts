import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';

/**
 * Opaque cursor for GET /games. It holds the id of the last game on the page
 * (the list is ordered newest first, id DESC) and a hash of the filters the page
 * was fetched with, so a cursor cannot be reused after the filters change.
 */
interface CursorPayload {
  id: number;
  f: string;
}

const invalid = () =>
  new BadRequestException({
    code: 'INVALID_CURSOR',
    message:
      'Cursor is invalid or does not match the current filters; restart from the first page',
  });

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

export function encodeCursor(id: number, hash: string): string {
  const payload: CursorPayload = { id, f: hash };
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

/** Returns the last id of the previous page, or throws 400 INVALID_CURSOR. */
export function decodeCursor(cursor: string, expectedHash: string): number {
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  const { id, f } = (payload ?? {}) as Partial<CursorPayload>;
  if (!Number.isSafeInteger(id) || (id as number) < 1 || f !== expectedHash)
    throw invalid();
  return id as number;
}
