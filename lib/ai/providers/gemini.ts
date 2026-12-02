import { AIProvider, EmbedResult, GenerateParams, GenerateResult } from '../provider';
import { logEvent } from '@/lib/server/logging';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
// `gemini-flash-lite-latest` is available to this project's Free Tier key.
const DEFAULT_MODEL = 'gemini-flash-lite-latest';
const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';
const EMBEDDING_DIMENSIONS = 1536;
const ACTIVITY_KEY_ENV: Record<string, string> = {
  clinic: 'GEMINI_API_KEY_DENTAL',
  imaging_center: 'GEMINI_API_KEY_IMAGING',
  dental_lab: 'GEMINI_API_KEY_LAB',
};
// Measured real-world latency on this project's Free Tier key reaches 7–11s
// under ordinary load; the old 15s cap left near-zero headroom (AbortError →
// opaque 500 → frontend showed "المساعد غير متاح" for messages that were only
// SLOW, not broken). 30s matches ollama's ceiling and keeps generation safe.
const REQUEST_TIMEOUT_MS = 30_000;

async function fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Gemini request timed out');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function providerError(response: Response): Promise<Error> {
  const body = await response.text().catch(() => 'response body unavailable');
  const safeBody = body
    .replace(/AIza[A-Za-z0-9_-]{20,}/g, 'AIza***')
    .replace(/AQ\.[A-Za-z0-9_-]{20,}/g, 'AQ.***')
    .slice(0, 500);
  const type = response.status === 401 || response.status === 403
    ? 'Authentication failed'
    : response.status === 429
      ? 'Rate limited'
      : response.status >= 500
        ? 'Gemini unavailable'
        : 'Gemini error';
  return new Error(`${type} (${response.status}) during generate: ${safeBody}`);
}

export function getApiKeyForActivity(activityType: string | null | undefined): string {
  const keyEnv = activityType ? ACTIVITY_KEY_ENV[activityType] : undefined;
  if (!keyEnv) throw new Error(`Missing API key for activity: ${activityType ?? 'unknown'}`);
  const key = process.env[keyEnv];
  if (!key) throw new Error(`Missing API key for activity: ${activityType}`);
  return key;
}

export function getGeminiProviderIdForActivity(activityType: string | null | undefined): string {
  switch (activityType) {
    case 'clinic': return 'gemini-dental';
    case 'imaging_center': return 'gemini-imaging';
    case 'dental_lab': return 'gemini-lab';
    default: throw new Error(`Unsupported AI activity: ${activityType ?? 'unknown'}`);
  }
}

function readGeminiTextStream(response: Response): ReadableStream<Uint8Array> {
  if (!response.body) throw new Error('Gemini returned an empty stream');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';

  const emitDataLine = (line: string, controller: ReadableStreamDefaultController<Uint8Array>) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') return;
    const payload = JSON.parse(data) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
    if (text) controller.enqueue(encoder.encode(text));
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          buffer += decoder.decode(value, { stream: !done });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) emitDataLine(line, controller);
          if (done) {
            if (buffer) emitDataLine(buffer, controller);
            controller.close();
            return;
          }
          if (lines.some((line) => line.trim().startsWith('data:'))) return;
        }
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
    },
  });
}

/**
 * Builds a Gemini provider bound to a specific API-key env var. The primary
 * instance reads GEMINI_API_KEY; a second instance (`gemini-fallback`) reads
 * GEMINI_API_KEY_FALLBACK so a dead or rate-limited primary key fails over to
 * another Gemini credential instead of a placeholder third-party provider.
 */
export function createGeminiProvider(id: string, keyEnv: string, activityType?: string): AIProvider {
  const getKey = () => activityType
    ? getApiKeyForActivity(activityType)
    : (() => {
      const key = process.env[keyEnv];
      if (!key) throw new Error(`Gemini API key is not configured. Set ${keyEnv} in the environment.`);
      return key;
    })();

  return {
  id,
  ...(activityType ? { activityType } : {}),

  async generate({ prompt, maxTokens = 1024, temperature = 0.2 }): Promise<GenerateResult> {
    const key = getKey();

    const model = process.env.GEMINI_MODEL ?? DEFAULT_MODEL;
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const response = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens, temperature },
      }),
    });

    if (!response.ok) {
      const error = await providerError(response);
      logEvent('gemini_generate_error', { status: response.status, model, error: error.message }, 'error');
      throw error;
    }

    const json = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
      modelVersion?: string;
    };
    const text = json.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? '')
      .join('')
      .trim();
    if (!text) throw new Error('Gemini returned an empty or malformed response');

    const promptTokens = json.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = json.usageMetadata?.candidatesTokenCount ?? 0;
    return {
      text,
      promptTokens,
      completionTokens,
      totalTokens: json.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens,
      model: json.modelVersion ?? model,
      raw: json,
    };
  },

  async embed(input: string): Promise<EmbedResult> {
    const key = getKey();

    const model = process.env.GEMINI_EMBEDDING_MODEL ?? DEFAULT_EMBEDDING_MODEL;
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(key)}`;
    const response = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: { parts: [{ text: input }] },
        outputDimensionality: EMBEDDING_DIMENSIONS,
      }),
    });

    if (!response.ok) {
      const error = await providerError(response);
      logEvent('gemini_embed_error', { status: response.status, model, error: error.message }, 'error');
      throw error;
    }

    const json = await response.json() as { embedding?: { values?: unknown } };
    const embedding = json.embedding?.values;
    if (!Array.isArray(embedding) || embedding.length !== EMBEDDING_DIMENSIONS || !embedding.every((value) => typeof value === 'number')) {
      throw new Error('Gemini returned an invalid embedding response');
    }

    return { embedding, raw: json };
  },

  async stream({ prompt, maxTokens = 1024, temperature = 0.2 }): Promise<ReadableStream<Uint8Array>> {
    const key = getKey();
    const model = process.env.GEMINI_MODEL ?? DEFAULT_MODEL;
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`;
    const response = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens, temperature },
      }),
    });
    if (!response.ok) {
      const error = await providerError(response);
      logEvent('gemini_stream_error', { status: response.status, model, error: error.message }, 'error');
      throw error;
    }
    return readGeminiTextStream(response);
  },
  } as AIProvider;
}

export const GeminiProvider: AIProvider = createGeminiProvider('gemini', 'GEMINI_API_KEY');
export const GeminiDentalProvider: AIProvider = createGeminiProvider('gemini-dental', '', 'clinic');
export const GeminiImagingProvider: AIProvider = createGeminiProvider('gemini-imaging', '', 'imaging_center');
export const GeminiLabProvider: AIProvider = createGeminiProvider('gemini-lab', '', 'dental_lab');

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}
