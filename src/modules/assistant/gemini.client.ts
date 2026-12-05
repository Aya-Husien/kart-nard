import { HttpException, HttpStatus, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GEMINI_MAX_OUTPUT_TOKENS, GEMINI_TIMEOUT_MS } from './assistant.constants.js';

export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  [key: string]: unknown;
}
export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}
export interface GeminiToolDeclaration {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}
export interface GeminiResult {
  content: GeminiContent | null;
  blocked: boolean;
}

/** Thin wrapper over the Gemini REST API (generateContent). Kept separate so tests can replace it. */
@Injectable()
export class GeminiClient {
  private readonly logger = new Logger(GeminiClient.name);

  constructor(private readonly config: ConfigService) {}

  async generate(
    systemPrompt: string,
    contents: GeminiContent[],
    tools: GeminiToolDeclaration[],
  ): Promise<GeminiResult> {
    const key = this.config.get<string>('GEMINI_API_KEY');
    if (!key) throw new ServiceUnavailableException('المساعد غير مفعّل حالياً');
    const model = this.config.get<string>('GEMINI_MODEL') || 'gemini-flash-latest';
    const level = this.config.get<string>('GEMINI_THINKING_LEVEL') ?? 'low';

    let res: Response;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          ...(tools.length ? { tools: [{ functionDeclarations: tools }] } : {}),
          generationConfig: {
            maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
            ...(level !== 'off' ? { thinkingConfig: { thinkingLevel: level } } : {}),
          },
        }),
      });
    } catch (error) {
      this.logger.warn(`Gemini request failed: ${(error as Error).name}`);
      throw new ServiceUnavailableException('المساعد مشغول هلأ، جرّب بعد شوي');
    }

    if (res.status === 429) throw new HttpException('المساعد عليه ضغط هلأ، جرّب بعد دقيقة', HttpStatus.TOO_MANY_REQUESTS);
    if (!res.ok) {
      // Never log the key or the conversation; the status is enough.
      this.logger.warn(`Gemini responded ${res.status}`);
      throw new ServiceUnavailableException('المساعد مشغول هلأ، جرّب بعد شوي');
    }
    const body = (await res.json()) as {
      candidates?: { content?: GeminiContent; finishReason?: string }[];
      promptFeedback?: { blockReason?: string };
    };
    const candidate = body.candidates?.[0];
    return { content: candidate?.content ?? null, blocked: !!body.promptFeedback?.blockReason || candidate?.finishReason === 'SAFETY' };
  }
}
