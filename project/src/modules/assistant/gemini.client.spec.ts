import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeminiClient } from './gemini.client.js';

const config = (values: Record<string, string>) => ({ get: (k: string) => values[k] }) as never;

afterEach(() => vi.unstubAllGlobals());

describe('GeminiClient', () => {
  it('answers 503 when no key is configured, without calling out', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(new GeminiClient(config({})).generate('s', [], [])).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the key in a header (not the URL) and returns the first candidate', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ candidates: [{ content: { role: 'model', parts: [{ text: 'hi' }] } }] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await new GeminiClient(config({ GEMINI_API_KEY: 'k', GEMINI_MODEL: 'm' })).generate('s', [], []);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/models/m:generateContent');
    expect(url).not.toContain('k=');
    expect(init.headers['x-goog-api-key']).toBe('k');
    expect(res.content?.parts[0]).toEqual({ text: 'hi' });
  });

  it('sends a low thinking level by default and omits it when set to off', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ candidates: [] }) });
    vi.stubGlobal('fetch', fetchMock);
    await new GeminiClient(config({ GEMINI_API_KEY: 'k' })).generate('s', [], []);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
    await new GeminiClient(config({ GEMINI_API_KEY: 'k', GEMINI_THINKING_LEVEL: 'off' })).generate('s', [], []);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).generationConfig).not.toHaveProperty('thinkingConfig');
  });

  it('maps quota exhaustion to 429 and other failures to 503', async () => {
    const client = new GeminiClient(config({ GEMINI_API_KEY: 'k' }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    await expect(client.generate('s', [], [])).rejects.toMatchObject({ status: 429 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));
    await expect(client.generate('s', [], [])).rejects.toMatchObject({ status: 503 });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('net')));
    await expect(client.generate('s', [], [])).rejects.toMatchObject({ status: 503 });
  });
});
