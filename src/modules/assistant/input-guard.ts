import {
  MAX_HISTORY_MESSAGES,
  MAX_HISTORY_TOTAL_CHARS,
  MAX_MESSAGE_CHARS,
  MAX_TOOL_TEXT_CHARS,
} from './assistant.constants.js';

export type ChatRole = 'user' | 'assistant';
export interface ChatTurn {
  role: ChatRole;
  content: string;
}

// Control chars (except \n and \t), zero-width and bidi override characters.
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁠-⁤﻿]/g;

/** Strips invisible/control characters, collapses blank runs and cuts to `max` characters. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const text = value
    .replace(INVISIBLE, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return [...text].slice(0, max).join('');
}

/** Text that comes from the database (descriptions, names): short, single line, plain. */
export function cleanDataText(value: unknown): string {
  return cleanText(value, MAX_TOOL_TEXT_CHARS).replace(/\s+/g, ' ');
}

/**
 * The client owns the history, so it is untrusted. Keep only user/assistant text turns,
 * cap count and size, and make sure it ends with a user turn and starts with one.
 */
export function sanitizeConversation(history: ChatTurn[] | undefined, message: string): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const turn of history ?? []) {
    if (turn?.role !== 'user' && turn?.role !== 'assistant') continue;
    const content = cleanText(turn.content, MAX_MESSAGE_CHARS);
    if (content) turns.push({ role: turn.role, content });
  }
  let recent = turns.slice(-MAX_HISTORY_MESSAGES);
  while (recent.length && recent[0]!.role !== 'user') recent = recent.slice(1);
  let total = 0;
  const kept: ChatTurn[] = [];
  for (const turn of [...recent].reverse()) {
    total += turn.content.length;
    if (total > MAX_HISTORY_TOTAL_CHARS) break;
    kept.unshift(turn);
  }
  while (kept.length && kept[0]!.role !== 'user') kept.shift();
  return [...kept, { role: 'user', content: cleanText(message, MAX_MESSAGE_CHARS) }];
}

/** Whole numbers only, inside [min, max]; anything else is dropped. */
export function intArg(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value)) return undefined;
  return value >= min && value <= max ? value : undefined;
}

export function numArg(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return value >= min && value <= max ? Math.round(value * 100) / 100 : undefined;
}

export function enumArg<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}
