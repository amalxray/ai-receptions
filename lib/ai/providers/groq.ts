import { AIProvider, DEFAULT_GROQ_MODEL, GenerateParams, GenerateResult } from '../provider';
import { logEvent } from '@/lib/server/logging';
import { openAICompatibleTextStream } from './openaiCompatibleStream';

/**
 * Groq serves an OpenAI-compatible chat endpoint. Activity-specific instances
 * share the implementation but use separate credentials and routing labels.
 */

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
// Overridable via GROQ_MODEL without a deploy.
const DEFAULT_MODEL = DEFAULT_GROQ_MODEL;
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_GENERATE_ATTEMPTS = 2;
const MAX_JSON_RETRY_TOKENS = 4000;
const MAX_CONTINUATION_SEGMENTS = 4;
const MAX_OVERLAP_CHARS = 2_000;

function appendContinuation(completeText: string, continuation: string): string {
  const maxOverlap = Math.min(MAX_OVERLAP_CHARS, completeText.length, continuation.length);
  for (let overlap = maxOverlap; overlap >= 12; overlap -= 1) {
    if (completeText.endsWith(continuation.slice(0, overlap))) return completeText + continuation.slice(overlap);
  }
  return completeText + continuation;
}
async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Groq request timed out');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Structured error from a non-OK Groq response. Never leaks the API key;
 * the resilience layer immediately moves to the next provider after failure.
 */
async function buildProviderError(response: Response, operation: string): Promise<Error> {
  let bodyText = '';
  try {
    bodyText = await response.text();
  } catch {
    bodyText = '(response body unavailable)';
  }
  const safeBody = bodyText
    .replace(/gsk_[A-Za-z0-9_-]{10,}/g, 'gsk_***')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***')
    .slice(0, 500);

  let errorType = 'Groq error';
  switch (response.status) {
    case 401: errorType = 'Authentication failed'; break;
    case 403: errorType = 'Permission denied'; break;
    case 404: errorType = 'Resource not found (possible invalid model)'; break;
    case 429: errorType = 'Rate limited'; break;
    case 500: errorType = 'Groq internal error'; break;
    case 502:
    case 503:
    case 504: errorType = 'Groq unavailable'; break;
  }
  return new Error(`${errorType} (${response.status}) during ${operation}: ${safeBody}`);
}

export function createGroqProvider(id: string, keyEnv: string, activityType?: string): AIProvider {
  const getKey = () => {
    const key = process.env[keyEnv];
    if (!key) throw new Error(`Groq API key is not configured. Set ${keyEnv} in the environment.`);
    return key;
  };

  return {
    id,
    ...(activityType ? { activityType } : {}),

    async generate(params: GenerateParams): Promise<GenerateResult> {
      const { prompt, maxTokens = 512, temperature = 0.2 } = params;
      const key = getKey();

      const baseRequestBody: Record<string, unknown> = {
        model: params.model ?? process.env.GROQ_MODEL ?? DEFAULT_MODEL,
        max_tokens: maxTokens,
        temperature,
      };
      if (params.responseFormat === 'json') {
        baseRequestBody.response_format = { type: 'json_object' };
      }

      let lastFinishReason: string | undefined;
      let lastCompletionTokens = 0;
      let completeText = '';
      let promptTokenTotal = 0;
      let completionTokenTotal = 0;
      let totalTokenTotal = 0;
      let continuationCount = 0;
      let messages: Array<{ role: string; content: string }> = [{ role: 'user', content: prompt }];

      while (continuationCount < MAX_CONTINUATION_SEGMENTS) {
        let segmentCompleted = false;
        let requestBody: Record<string, unknown> = { ...baseRequestBody, messages };
        for (let attempt = 1; attempt <= MAX_GENERATE_ATTEMPTS; attempt += 1) {
        const res = await fetchWithTimeout(GROQ_CHAT_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify(requestBody),
        }, REQUEST_TIMEOUT_MS);

        if (!res.ok) {
          const err = await buildProviderError(res, 'generate');
          const currentMaxTokens = requestBody.max_tokens;
          const isJsonTokenLimitError = params.responseFormat === 'json'
            && res.status === 400
            && /json_validate_failed|max completion tokens reached/i.test(err.message);
          const retryMaxTokens = typeof currentMaxTokens === 'number'
            ? Math.min(currentMaxTokens * 2, MAX_JSON_RETRY_TOKENS)
            : MAX_JSON_RETRY_TOKENS;
          const shouldRetryJson = isJsonTokenLimitError
            && attempt < MAX_GENERATE_ATTEMPTS
            && typeof currentMaxTokens === 'number'
            && retryMaxTokens > currentMaxTokens;

          logEvent(
            'groq_generate_error',
            { provider: id, status: res.status, error: err.message },
            shouldRetryJson ? 'warn' : 'error',
          );
          if (shouldRetryJson) {
            requestBody.max_tokens = retryMaxTokens;
            logEvent('groq_generate_retry', {
              provider: id,
              reason: 'json_token_limit',
              attempt,
              max_tokens: retryMaxTokens,
            }, 'warn');
            continue;
          }
          throw err;
        }

        let json: unknown;
        try {
          json = await res.json();
        } catch {
          logEvent('groq_generate_parse_error', { provider: id, error: 'Invalid JSON from provider' }, 'error');
          throw new Error('AI provider returned an empty or malformed response: invalid JSON');
        }

        const data = (json ?? {}) as Record<string, unknown>;
        const choices = data.choices;
        if (!Array.isArray(choices) || choices.length === 0) {
          throw new Error('AI provider returned an empty or malformed response: missing choices array');
        }
        const firstChoice = choices[0] as Record<string, unknown>;
        const message = firstChoice?.message as Record<string, unknown> | undefined;
        const text = typeof message?.content === 'string' ? message.content.trim() : '';
        const finishReason = firstChoice?.finish_reason as string | undefined;
        const usage = data.usage as Record<string, unknown> | undefined;
        const promptTokens = typeof usage?.prompt_tokens === 'number' ? usage.prompt_tokens : 0;
        const completionTokens = typeof usage?.completion_tokens === 'number' ? usage.completion_tokens : 0;
        const totalTokens = typeof usage?.total_tokens === 'number' ? usage.total_tokens : promptTokens + completionTokens;
        const model = typeof data.model === 'string' ? data.model : undefined;

        logEvent('groq_generate_response', {
          provider: id,
          model: model ?? null,
          finish_reason: finishReason ?? null,
          completion_tokens: completionTokens,
          attempt,
          continuation: continuationCount,
        }, text ? 'info' : 'warn');

        if (finishReason === 'length') {
          lastFinishReason = finishReason;
          lastCompletionTokens = completionTokens;
          if (params.responseFormat === 'json') {
            throw new Error('Groq JSON response was truncated at the token limit');
          }
          if (!text) {
            if (attempt < MAX_GENERATE_ATTEMPTS) {
              await new Promise<void>((resolve) => setTimeout(resolve, 2000 * attempt));
              continue;
            }
            break;
          }

          completeText = appendContinuation(completeText, text);
          promptTokenTotal += promptTokens;
          completionTokenTotal += completionTokens;
          totalTokenTotal += totalTokens;
          continuationCount += 1;
          if (continuationCount >= MAX_CONTINUATION_SEGMENTS) {
            throw new Error(`Groq response remains truncated after ${MAX_CONTINUATION_SEGMENTS} continuation segments`);
          }
          messages = [
            { role: 'user', content: prompt },
            { role: 'assistant', content: completeText },
            { role: 'user', content: 'Continue exactly where the previous response ended. Do not repeat any existing text, do not summarize or omit content, and output only the continuation.' },
          ];
          segmentCompleted = true;
          break;
        }

        if (text || finishReason === 'content_filter') {
          promptTokenTotal += promptTokens;
          completionTokenTotal += completionTokens;
          totalTokenTotal += totalTokens;
          return {
            text: appendContinuation(completeText, text),
            promptTokens: promptTokenTotal,
            completionTokens: completionTokenTotal,
            totalTokens: totalTokenTotal,
            model,
            finishReason,
            raw: json,
          };
        }

        lastFinishReason = finishReason;
        lastCompletionTokens = completionTokens;
        if (attempt < MAX_GENERATE_ATTEMPTS) {
          await new Promise<void>((resolve) => setTimeout(resolve, 2000 * attempt));
        }
      }
        if (!segmentCompleted) break;
      }

      throw new Error(
        `Groq returned empty response after ${MAX_GENERATE_ATTEMPTS} attempts `
        + `(finish_reason: ${lastFinishReason ?? 'unknown'}, completion_tokens: ${lastCompletionTokens})`,
      );
    },

    async stream({ prompt, model: requestedModel, maxTokens = 1024, temperature = 0.2 }): Promise<ReadableStream<Uint8Array>> {
      const key = getKey();

      const model = requestedModel ?? process.env.GROQ_MODEL ?? DEFAULT_MODEL;
      const res = await fetchWithTimeout(GROQ_CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: maxTokens,
          temperature,
          stream: true,
        }),
      }, REQUEST_TIMEOUT_MS);

      if (!res.ok) {
        const err = await buildProviderError(res, 'stream');
        logEvent('groq_stream_error', { provider: id, status: res.status, model, error: err.message }, 'error');
        throw err;
      }

      return openAICompatibleTextStream(res);
    },
  };
}

export const GroqProvider = createGroqProvider('groq', 'GROQ_API_KEY');
export const GroqDentalProvider = createGroqProvider('groq-dental', 'GROQ_API_KEY_DENTAL', 'clinic');
export const GroqImagingProvider = createGroqProvider('groq-imaging', 'GROQ_API_KEY_IMAGING', 'imaging_center');
export const GroqLabProvider = createGroqProvider('groq-lab', 'GROQ_API_KEY_LAB', 'dental_lab');

/** Returns whether the Groq provider is configured (API key present). Never returns the key. */
export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY);
}
