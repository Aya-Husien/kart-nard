// Search normalisation shared by the SQL side (Postgres translate()) and the JS side,
// so a user's text and the stored text are folded the same way before comparing.

/** Each char in FROM is replaced by the char at the same index in TO. */
const REPLACE_FROM = 'أإآٱةىئؤیک٠١٢٣٤٥٦٧٨٩';
const REPLACE_TO = 'ااااهييويك0123456789';

/** Tashkeel (U+064B–U+0652), superscript alef (U+0670) and tatweel (U+0640): removed. */
const REMOVE = 'ًٌٍَُِّْٰـ';

/**
 * Arguments for Postgres `translate(col, from, to)`. Characters in `from` that have
 * no counterpart in `to` are deleted, which is how the REMOVE set is dropped.
 */
export const PG_TRANSLATE_FROM = REPLACE_FROM + REMOVE;
export const PG_TRANSLATE_TO = REPLACE_TO;

const REPLACE_MAP = new Map(
  [...REPLACE_FROM].map((c, i) => [c, REPLACE_TO[i]]),
);
const REMOVE_SET = new Set(REMOVE);

/** Folds Arabic letter variants, digits and diacritics, then lower-cases. */
export function normalizeArabic(text: string): string {
  let out = '';
  for (const ch of text) {
    if (REMOVE_SET.has(ch)) continue;
    out += REPLACE_MAP.get(ch) ?? ch;
  }
  return out.toLowerCase();
}

/** Max words taken from a search query; extra words are ignored. */
export const MAX_SEARCH_TERMS = 5;

/**
 * Drops the Arabic definite article so "الشطرنج" also finds "شطرنج". Matching is by
 * substring, so the shorter word still finds every text that has the article.
 */
const stripArticle = (word: string): string =>
  word.startsWith('ال') && word.length >= 4 ? word.slice(2) : word;

/** Splits a query into normalised words, dropping empties and duplicates. */
export function searchTerms(q: string | undefined): string[] {
  if (!q) return [];
  const words = normalizeArabic(q)
    .split(/\s+/)
    .filter(Boolean)
    .map(stripArticle);
  return [...new Set(words)].slice(0, MAX_SEARCH_TERMS);
}

/** `%term%` for ILIKE, with the LIKE wildcards in the user's text escaped. */
export function containsPattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
