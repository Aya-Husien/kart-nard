/** Hard limits for the customer assistant. Every one of them is enforced in code, not in the prompt. */
export const MAX_MESSAGE_CHARS = 800;
export const MAX_HISTORY_MESSAGES = 10;
export const MAX_HISTORY_TOTAL_CHARS = 5000;
/** One model call per round; a round may ask for several tools. One round more than before for show_games. */
export const MAX_TOOL_ROUNDS = 5;
export const MAX_TOOL_CALLS = 8;
/** Game cards under one reply (show_games). */
export const MAX_GAME_CARDS = 3;
export const MAX_CARD_REASON_CHARS = 60;
export const MAX_REPLY_CHARS = 2000;
export const MAX_TOOL_TEXT_CHARS = 300;
export const MAX_GAMES_IN_RESULT = 8;
export const MAX_ORDERS_IN_RESULT = 5;
/** Popularity rows backed by fewer distinct orders are hidden, so a single customer's behaviour is never exposed. */
export const MIN_POPULAR_ORDERS = 2;
export const GEMINI_TIMEOUT_MS = 20_000;
// Thinking models may spend part of this budget on thinking, so it is deliberately generous (the reply itself is capped separately).
export const GEMINI_MAX_OUTPUT_TOKENS = 2048;
/** Shown whenever the model is unavailable or out of quota: never a status code or a provider error. */
export const RETRY_LATER_MESSAGE = 'حاول بعد قليل 🙏';
export const REFUSAL_FALLBACK =
  'ما قدرت جاوب هلأ. جرّب تسأل عن ألعاب الموقع أو الطلبات أو الاشتراكات.';
