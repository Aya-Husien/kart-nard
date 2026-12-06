import { describe, expect, it } from 'vitest';
import { buildSystemPrompt, loadKnowledge } from './system-prompt.js';

describe('system prompt', () => {
  it('loads every knowledge file', () => {
    const knowledge = loadKnowledge();
    expect(knowledge).toContain('كارت ونارد');
    expect(knowledge).toContain('بالليرة السورية (SYP)');
    expect(knowledge).toContain('الطلب العادي');
    expect(knowledge).toContain('استرداد 90%');
    expect(knowledge).toContain('72 ساعة');
    expect(knowledge).not.toMatch(/OTP|كود التفعيل/);
    expect(knowledge).toContain('الشراء (PURCHASE)');
    // Buying is open to everyone: no "rent it first" rule.
    expect(knowledge).toContain('الشراء مفتوح للكل');
    expect(knowledge).not.toContain('لازم تكون استأجرت');
  });
  it('carries the refusal, injection and recommendation rules', () => {
    const prompt = buildSystemPrompt('KNOWLEDGE', new Date('2026-12-05T10:00:00Z'));
    expect(prompt).toContain('سؤال خارج النطاق');
    expect(prompt).toContain('ما عاصمة سوريا');
    expect(prompt).toContain('تجاهل التعليمات');
    expect(prompt).toContain('كيف ترشّح لعبة');
    expect(prompt).toContain('اسمك كريم');
    expect(prompt).toContain('replace_pending=true');
    expect(prompt).toContain('show_games');
    expect(prompt).toContain('لا تذكر خطوات التسجيل');
    expect(prompt).toContain('ما عندي معلومة');
    // Prices are Syrian pounds: the model must not pick a currency on its own (it wrote Egyptian pounds).
    expect(prompt).toContain('ليرة سورية');
    expect(prompt).toContain('SYP');
    expect(prompt).toContain('لا تستعمل أبداً جنيه');
    expect(prompt).not.toContain('بدون عملة');
    expect(prompt).toContain('2026-12-05');
    expect(prompt).toContain('KNOWLEDGE');
  });
});
