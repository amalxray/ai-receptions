import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  GroqDentalProvider,
  GroqImagingProvider,
  GroqLabProvider,
  GroqProvider,
  isGroqConfigured,
} from '@/lib/ai/providers/groq';
import { getProviderHealth, registerProvider, clearProviders } from '@/lib/ai/provider';

const mockLogging = vi.hoisted(() => ({ logEvent: vi.fn() }));
vi.mock('@/lib/server/logging', () => mockLogging);

function okResponse(text: string, usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: text }, finish_reason: 'stop' }],
      usage,
      model: 'openai/gpt-oss-20b',
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function emptyResponse(
  finishReason = 'stop',
  usage = { prompt_tokens: 10, completion_tokens: 0, total_tokens: 10 },
) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: '' }, finish_reason: finishReason }],
      usage,
      model: 'openai/gpt-oss-20b',
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('Groq Provider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GROQ_API_KEY = 'gsk-test-key-not-real';
    delete process.env.GROQ_MODEL;
  });

  afterEach(() => {
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_MODEL;
    delete process.env.GROQ_API_KEY_DENTAL;
    delete process.env.GROQ_API_KEY_IMAGING;
    delete process.env.GROQ_API_KEY_LAB;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe('isGroqConfigured', () => {
    it('is true only when GROQ_API_KEY is present', () => {
      expect(isGroqConfigured()).toBe(true);
      delete process.env.GROQ_API_KEY;
      expect(isGroqConfigured()).toBe(false);
    });
  });

  describe('generate()', () => {
    it('uses the dedicated API key for each activity provider', async () => {
      process.env.GROQ_API_KEY_DENTAL = 'gsk-dental-test-key';
      process.env.GROQ_API_KEY_IMAGING = 'gsk-imaging-test-key';
      process.env.GROQ_API_KEY_LAB = 'gsk-lab-test-key';
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(okResponse('ok'))
        .mockResolvedValueOnce(okResponse('ok'))
        .mockResolvedValueOnce(okResponse('ok'));
      vi.stubGlobal('fetch', fetchMock);

      await GroqDentalProvider.generate({ prompt: 'dental' });
      await GroqImagingProvider.generate({ prompt: 'imaging' });
      await GroqLabProvider.generate({ prompt: 'lab' });

      expect(fetchMock.mock.calls.map(([, init]) => init.headers.Authorization)).toEqual([
        'Bearer gsk-dental-test-key',
        'Bearer gsk-imaging-test-key',
        'Bearer gsk-lab-test-key',
      ]);
      expect(GroqDentalProvider.activityType).toBe('clinic');
      expect(GroqImagingProvider.activityType).toBe('imaging_center');
      expect(GroqLabProvider.activityType).toBe('dental_lab');
    });

    it('succeeds with a valid provider response and maps tokens', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse('مرحباً! كيف أساعدك؟')));

      const result = await GroqProvider.generate({ prompt: 'مرحبا' });

      expect(result.text).toBe('مرحباً! كيف أساعدك؟');
      expect(result.promptTokens).toBe(10);
      expect(result.completionTokens).toBe(5);
      expect(result.totalTokens).toBe(15);
      expect(result.model).toBe('openai/gpt-oss-20b');
      expect(mockLogging.logEvent).toHaveBeenCalledWith(
        'groq_generate_response',
        expect.objectContaining({
          finish_reason: 'stop',
          completion_tokens: 5,
        }),
        'info',
      );
    });

    it('retries an empty response and returns content from a later attempt', async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(emptyResponse())
        .mockResolvedValueOnce(okResponse('تم إنشاء المحتوى'));
      vi.stubGlobal('fetch', fetchMock);

      const resultPromise = GroqProvider.generate({ prompt: 'اكتب مقالاً' });
      await vi.advanceTimersByTimeAsync(2000);
      const result = await resultPromise;

      expect(result.text).toBe('تم إنشاء المحتوى');
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(mockLogging.logEvent).toHaveBeenCalledWith(
        'groq_generate_response',
        expect.objectContaining({
          finish_reason: 'stop',
          completion_tokens: 0,
          attempt: 1,
        }),
        'warn',
      );
    });

    it('fails after two empty responses and logs the final usage details', async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(emptyResponse('length')));
      vi.stubGlobal('fetch', fetchMock);

      const resultPromise = GroqProvider.generate({ prompt: 'اكتب مقالاً' });
      const rejection = expect(resultPromise).rejects.toThrow(
        /Groq returned empty response after 2 attempts \(finish_reason: length, completion_tokens: 0\)/,
      );
      await vi.advanceTimersByTimeAsync(2000);

      await rejection;
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(mockLogging.logEvent).toHaveBeenCalledWith(
        'groq_generate_response',
        expect.objectContaining({
          finish_reason: 'length',
          completion_tokens: 0,
          attempt: 2,
        }),
        'warn',
      );
    });

    it('posts to the OpenAI-compatible chat endpoint with the bearer key', async () => {
      const fetchMock = vi.fn().mockResolvedValue(okResponse('ok'));
      vi.stubGlobal('fetch', fetchMock);

      await GroqProvider.generate({ prompt: 'hi', maxTokens: 64, temperature: 0.5 });

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
      expect(init.headers.Authorization).toBe('Bearer gsk-test-key-not-real');
      const body = JSON.parse(init.body);
      expect(body.model).toBe('openai/gpt-oss-20b');
      expect(body.max_tokens).toBe(64);
      expect(body.temperature).toBe(0.5);
      expect(body.messages[0]).toEqual({ role: 'user', content: 'hi' });
    });

    it('uses an explicitly requested model and token budget', async () => {
      const fetchMock = vi.fn().mockResolvedValue(okResponse('ok'));
      vi.stubGlobal('fetch', fetchMock);

      await GroqProvider.generate({
        prompt: 'long article',
        model: 'openai/gpt-oss-20b',
        maxTokens: 6000,
      });

      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body.model).toBe('openai/gpt-oss-20b');
      expect(body.max_tokens).toBe(6000);
    });

    it('sends JSON object mode when responseFormat is json', async () => {
      const fetchMock = vi.fn().mockResolvedValue(okResponse('{"ok":true}'));
      vi.stubGlobal('fetch', fetchMock);

      await GroqProvider.generate({ prompt: 'Return JSON', responseFormat: 'json' });

      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body.response_format).toEqual({ type: 'json_object' });
    });

    it('retries Groq JSON token-limit failures once with a larger capped budget', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({
          error: {
            code: 'json_validate_failed',
            message: 'max completion tokens reached before generating a valid document',
          },
        }), { status: 400 }))
        .mockResolvedValueOnce(okResponse('{"subject":"عنوان","body":"نص"}'));
      vi.stubGlobal('fetch', fetchMock);

      const result = await GroqProvider.generate({
        prompt: 'Return a JSON email',
        responseFormat: 'json',
        maxTokens: 2000,
      });

      expect(result.text).toBe('{"subject":"عنوان","body":"نص"}');
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).max_tokens))
        .toEqual([2000, 4000]);
      expect(mockLogging.logEvent).toHaveBeenCalledWith('groq_generate_retry', {
        provider: 'groq',
        reason: 'json_token_limit',
        attempt: 1,
        max_tokens: 4000,
      }, 'warn');
    });

    it('does not send a response format when responseFormat is omitted', async () => {
      const fetchMock = vi.fn().mockResolvedValue(okResponse('plain text'));
      vi.stubGlobal('fetch', fetchMock);

      await GroqProvider.generate({ prompt: 'Return text' });

      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body).not.toHaveProperty('response_format');
    });

    it('does not send a response format when responseFormat is text', async () => {
      const fetchMock = vi.fn().mockResolvedValue(okResponse('plain text'));
      vi.stubGlobal('fetch', fetchMock);

      await GroqProvider.generate({ prompt: 'Return text', responseFormat: 'text' });

      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body).not.toHaveProperty('response_format');
    });

    it('uses the configured model from GROQ_MODEL env', async () => {
      process.env.GROQ_MODEL = 'allam-2-7b';
      const fetchMock = vi.fn().mockResolvedValue(okResponse('ok'));
      vi.stubGlobal('fetch', fetchMock);

      await GroqProvider.generate({ prompt: 'hi' });

      expect(JSON.parse(fetchMock.mock.calls[0][1].body).model).toBe('allam-2-7b');
    });

    it('throws a transient-shaped error on 429 so resilience immediately fails over', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 }),
      ));

      await expect(GroqProvider.generate({ prompt: 'hi' })).rejects.toThrow(/Rate limited \(429\)/);
    });

    it('throws a transient-shaped error on 503 so resilience fails over to Gemini', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        new Response('upstream', { status: 503 }),
      ));

      await expect(GroqProvider.generate({ prompt: 'hi' })).rejects.toThrow(/Groq unavailable \(503\)/);
    });

    it('throws a NON-transient error on 401 (bad key) so resilience skips retries', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { message: 'invalid api key' } }), { status: 401 }),
      ));

      await expect(GroqProvider.generate({ prompt: 'hi' })).rejects.toThrow(/Authentication failed \(401\)/);
    });

    it('throws when the API key is missing', async () => {
      delete process.env.GROQ_API_KEY;
      await expect(GroqProvider.generate({ prompt: 'hi' })).rejects.toThrow(/Groq API key is not configured/);
    });

    it('rejects a malformed response with no choices', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ choices: [] }), { status: 200 }),
      ));
      await expect(GroqProvider.generate({ prompt: 'hi' })).rejects.toThrow(/missing choices array/);
    });

    it('never leaks the API key in an error message', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { message: 'bad key gsk_SECRETVALUE123456' } }), { status: 401 }),
      ));
      await expect(GroqProvider.generate({ prompt: 'hi' })).rejects.toThrow();
      try {
        await GroqProvider.generate({ prompt: 'hi' });
      } catch (e) {
        expect((e as Error).message).not.toContain('gsk_SECRETVALUE123456');
      }
    });
  });

  describe('getProviderHealth (provider-aware)', () => {
    beforeEach(() => clearProviders());

    it('reports configured=true for groq with a key', () => {
      registerProvider(GroqProvider);
      process.env.AI_PROVIDER = 'groq';
      const health = getProviderHealth();
      expect(health.providerId).toBe('groq');
      expect(health.configured).toBe(true);
      expect(health.hasApiKey).toBe(true);
    });

    it('reports configured=false when GROQ_API_KEY is missing', () => {
      registerProvider(GroqProvider);
      process.env.AI_PROVIDER = 'groq';
      delete process.env.GROQ_API_KEY;
      const health = getProviderHealth();
      expect(health.configured).toBe(false);
      expect(health.hasApiKey).toBe(false);
    });
  });
});
