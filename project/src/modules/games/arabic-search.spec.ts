import { describe, it, expect } from 'vitest';
import {
  PG_TRANSLATE_FROM,
  PG_TRANSLATE_TO,
  containsPattern,
  normalizeArabic,
  searchTerms,
} from './arabic-search.js';

describe('normalizeArabic', () => {
  it('folds alef, teh marbuta, alef maqsura and hamza seats', () => {
    expect(normalizeArabic('أإآٱا')).toBe('ااااا');
    expect(normalizeArabic('لعبة')).toBe('لعبه');
    expect(normalizeArabic('مستوى')).toBe('مستوي');
    expect(normalizeArabic('مؤتمر عائلة')).toBe('موتمر عايله');
  });

  it('drops diacritics and tatweel', () => {
    expect(normalizeArabic('شَطْرَنْج')).toBe('شطرنج');
    expect(normalizeArabic('شطـــرنج')).toBe('شطرنج');
  });

  it('turns Arabic digits into Latin and lower-cases Latin text', () => {
    expect(normalizeArabic('٧ Wonders')).toBe('7 wonders');
  });

  it('matches what Postgres translate() does with the exported arguments', () => {
    // translate(): chars past the end of `to` are deleted.
    const pgTranslate = (s: string) =>
      [...s]
        .map((c) => {
          const i = [...PG_TRANSLATE_FROM].indexOf(c);
          return i === -1 ? c : ([...PG_TRANSLATE_TO][i] ?? '');
        })
        .join('');
    const sample = 'أَلعـابٌ إستراتيجيّة ٣ ى ئ ؤ';
    expect(pgTranslate(sample)).toBe(normalizeArabic(sample));
  });
});

describe('searchTerms', () => {
  it('splits on whitespace, removes duplicates and caps the word count', () => {
    expect(searchTerms('  لعبة   لعبه  ورق ')).toEqual(['لعبه', 'ورق']);
    expect(searchTerms('a b c d e f g')).toHaveLength(5);
    expect(searchTerms(undefined)).toEqual([]);
  });

  it('drops the definite article but keeps short words whole', () => {
    expect(searchTerms('الشَّطرنج')).toEqual(['شطرنج']);
    expect(searchTerms('الإستراتيجية')).toEqual(['استراتيجيه']);
    expect(searchTerms('الو')).toEqual(['الو']);
  });
});

describe('containsPattern', () => {
  it('escapes LIKE wildcards in user input', () => {
    expect(containsPattern('100%_x\\')).toBe('%100\\%\\_x\\\\%');
  });
});
