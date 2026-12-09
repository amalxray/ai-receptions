import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

import {
  isTransientAiError,
  failoverCandidates,
  generateWithFailover,
  openStreamWithFailover,
} from '@/lib/ai/resilience';
import { registerProvider, clearProviders } from '@/lib/ai/provider';
import { getActivityProviderRoute } from '@/lib/ai/providers/registry';
import { buildPrompt } from '@/lib/ai/promptManager';
import { logEvent } from '@/lib/server/logging';

const originalEnv = process.env.AI_PROVIDER;

beforeEach(() => {
  clearProviders();
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  if (originalEnv === undefined) delete process.env.AI_PROVIDER;
  else process.env.AI_PROVIDER = originalEnv;
});

describe('isTransientAiError — provider failure classification', () => {
  it('classifies rate limits, timeouts and server errors as transient', () => {
    expect(isTransientAiError(new Error('Rate limited (429) during generate'))).toBe(true);
    expect(isTransientAiError(new Error('Anthropic request timed out'))).toBe(true);
    expect(isTransientAiError(new Error('Anthropic internal error (500)'))).toBe(true);
    expect(isTransientAiError(new Error('fetch failed'))).toBe(true);
  });

  it('classifies auth/permission/malformed as NON-transient', () => {
    expect(isTransientAiError(new Error('Authentication failed (401)'))).toBe(false);
    expect(isTransientAiError(new Error('Permission denied (403)'))).toBe(false);
    expect(isTransientAiError(new Error('Anthropic returned an empty or malformed response'))).toBe(false);
  });
});

describe('failoverCandidates — ordering & Ollama policy', () => {
  it('prefers explicit → configured → other cloud providers', () => {
    process.env.AI_PROVIDER = 'anthropic';
    registerProvider({ id: 'openai', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'ollama', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'anthropic', generate: async () => ({ text: '' }) });

    const ids = failoverCandidates(null).map((c) => c.id);
    expect(ids[0]).toBe('anthropic');
    expect(ids).toContain('openai');
    // Ollama excluded from AUTOMATIC failover unless explicitly configured
    expect(ids).not.toContain('ollama');
  });

  it('includes ollama only when explicitly configured', () => {
    process.env.AI_PROVIDER = 'ollama';
    registerProvider({ id: 'ollama', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'openai', generate: async () => ({ text: '' }) });
    const ids = failoverCandidates(null).map((c) => c.id);
    expect(ids[0]).toBe('ollama');
  });

  it('can constrain an isolated caller to its explicit provider chain', () => {
    process.env.AI_PROVIDER = 'openai';
    registerProvider({ id: 'openai', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'gemini', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'groq', generate: async () => ({ text: '' }) });

    const ids = failoverCandidates('gemini', ['gemini', 'groq']).map((c) => c.id);
    expect(ids).toEqual(['gemini', 'groq']);
  });

  it('routes each activity exclusively through its own Groq provider', async () => {
    process.env.AI_PROVIDER = 'openai';
    registerProvider({ id: 'openai', generate: async () => ({ text: '' }) });
    const activities = [
      { activity: 'clinic', gemini: 'gemini-dental', groq: 'groq-dental', key: 'GROQ_API_KEY_DENTAL' },
      { activity: 'imaging_center', gemini: 'gemini-imaging', groq: 'groq-imaging', key: 'GROQ_API_KEY_IMAGING' },
      { activity: 'dental_lab', gemini: 'gemini-lab', groq: 'groq-lab', key: 'GROQ_API_KEY_LAB' },
    ] as const;
    const providerCalls: Record<string, number> = {};

    for (const { activity, gemini, groq } of activities) {
      for (const id of [gemini, groq]) {
        providerCalls[id] = 0;
        registerProvider({
          id,
          activityType: activity,
          generate: async () => {
            providerCalls[id]++;
            return { text: id };
          },
        });
      }
    }

    for (const { activity, groq, key } of activities) {
      const route = getActivityProviderRoute(activity);
      expect(route).toEqual({
        primaryProviderId: groq,
        allowedProviderIds: [groq],
        keyEnvNames: [key],
      });
      expect(failoverCandidates(
        route.primaryProviderId,
        route.allowedProviderIds,
        activity,
      ).map((candidate) => candidate.id)).toEqual([groq]);

      const result = await generateWithFailover({
        prompt: 'activity prompt',
        preferredProviderId: route.primaryProviderId,
        allowedProviderIds: route.allowedProviderIds,
        activityType: activity,
      });
      expect(result.providerId).toBe(groq);
    }

    expect(providerCalls).toEqual({
      'gemini-dental': 0,
      'groq-dental': 1,
      'gemini-imaging': 0,
      'groq-imaging': 1,
      'gemini-lab': 0,
      'groq-lab': 1,
    });
  });

  it('passes the unchanged imaging prompt to Groq', async () => {
    process.env.AI_PROVIDER = 'openai';
    const imagingPrompt = buildPrompt(null, 'أريد بانوراما وCT', [], [], undefined, {
      activityType: 'imaging_center',
    });
    let receivedPrompt = '';
    let dentalFallbackCalls = 0;
    let geminiCalls = 0;
    registerProvider({
      id: 'gemini-imaging',
      activityType: 'imaging_center',
      generate: async () => {
        geminiCalls++;
        return { text: 'unexpected Gemini reply' };
      },
    });
    registerProvider({
      id: 'groq-imaging',
      activityType: 'imaging_center',
      generate: async ({ prompt }) => {
        receivedPrompt = prompt;
        return { text: 'imaging reply' };
      },
    });
    registerProvider({
      id: 'groq-dental',
      activityType: 'clinic',
      generate: async () => {
        dentalFallbackCalls++;
        return { text: 'wrong activity' };
      },
    });

    const route = getActivityProviderRoute('imaging_center');
    const result = await generateWithFailover({
      prompt: imagingPrompt,
      preferredProviderId: route.primaryProviderId,
      allowedProviderIds: route.allowedProviderIds,
      activityType: 'imaging_center',
    });

    expect(result.providerId).toBe('groq-imaging');
    expect(receivedPrompt).toContain('بانوراما');
    expect(receivedPrompt).toContain('CT');
    expect(receivedPrompt).not.toContain('تنظيف');
    expect(dentalFallbackCalls).toBe(0);
    expect(geminiCalls).toBe(0);
  });

  it('opens the dental Groq stream directly without trying Gemini or another activity', async () => {
    process.env.AI_PROVIDER = 'openai';
    const dentalPrompt = buildPrompt(null, 'لدي ألم وأريد تنظيف الأسنان', [], [], undefined, {
      activityType: 'clinic',
    });
    let receivedPrompt = '';
    let geminiStreamCalls = 0;
    let imagingStreamCalls = 0;
    const route = getActivityProviderRoute('clinic');
    const fallbackStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('Groq fallback'));
        controller.close();
      },
    });

    registerProvider({
      id: 'gemini-dental',
      activityType: 'clinic',
      generate: async () => ({ text: '' }),
      stream: async () => {
        geminiStreamCalls++;
        throw new Error('Gemini must not be used by activity chat');
      },
    });
    registerProvider({
      id: 'groq-dental',
      activityType: 'clinic',
      generate: async () => ({ text: '' }),
      stream: async ({ prompt }) => {
        receivedPrompt = prompt;
        return fallbackStream;
      },
    });
    registerProvider({
      id: 'groq-imaging',
      activityType: 'imaging_center',
      generate: async () => ({ text: '' }),
      stream: async () => {
        imagingStreamCalls++;
        return fallbackStream;
      },
    });

    const result = await openStreamWithFailover({
      prompt: dentalPrompt,
      preferredProviderId: route.primaryProviderId,
      allowedProviderIds: route.allowedProviderIds,
      activityType: 'clinic',
    });
    const reader = result.stream.getReader();
    const chunk = await reader.read();

    expect(result.providerId).toBe('groq-dental');
    expect(new TextDecoder().decode(chunk.value)).toBe('Groq fallback');
    expect(receivedPrompt).toContain('تنظيف');
    expect(receivedPrompt).toContain('ألم');
    expect(imagingStreamCalls).toBe(0);
    expect(geminiStreamCalls).toBe(0);
    expect(logEvent).toHaveBeenCalledWith('ai_stream_open_attempt_started', {
      provider: 'groq-dental',
      activity: 'clinic',
      stage: 'stream_open',
    });
    expect(logEvent).toHaveBeenCalledWith('ai_stream_provider_selected', {
      provider: 'groq-dental',
      activity: 'clinic',
    });
  });
});

describe('openStreamWithFailover — resilient stream OPEN (STEP 8)', () => {
  it('opens a stream from the primary provider on first attempt', async () => {
    process.env.AI_PROVIDER = 'openai';
    const stream = new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode('hi')); c.close(); },
    });
    registerProvider({ id: 'openai', generate: async () => ({ text: '' }), stream: async () => stream });
    const res = await openStreamWithFailover({ prompt: 'p' });
    expect(res.providerId).toBe('openai');
    expect(res.stream).toBe(stream);
  });

  it('fails over immediately on a stream rate limit instead of retrying that provider', async () => {
    process.env.AI_PROVIDER = 'primary';
    const stream = new ReadableStream({ start(c) { c.close(); } });
    let calls = 0;
    registerProvider({
      id: 'primary',
      generate: async () => ({ text: '' }),
      stream: async () => { calls++; throw new Error('Rate limited (429)'); },
    });
    registerProvider({ id: 'openai', generate: async () => ({ text: '' }), stream: async () => stream });
    const res = await openStreamWithFailover({ prompt: 'p' });
    expect(res.providerId).toBe('openai');
    expect(calls).toBe(1);
  });

  it('fails over to a secondary provider when the primary stream keeps failing', async () => {
    process.env.AI_PROVIDER = 'primary';
    let primaryCalls = 0;
    registerProvider({
      id: 'primary',
      generate: async () => ({ text: '' }),
      stream: async () => { primaryCalls++; throw new Error('Anthropic request timed out'); },
    });
    const stream = new ReadableStream({ start(c) { c.close(); } });
    registerProvider({ id: 'openai', generate: async () => ({ text: '' }), stream: async () => stream });
    const res = await openStreamWithFailover({ prompt: 'p' });
    expect(res.providerId).toBe('openai');
    expect(primaryCalls).toBe(1);
  });

  it('throws when every provider stream fails (graceful degradation keeps working)', async () => {
    process.env.AI_PROVIDER = 'a';
    registerProvider({ id: 'a', generate: async () => ({ text: '' }), stream: async () => { throw new Error('Rate limited (429)'); } });
    registerProvider({ id: 'b', generate: async () => ({ text: '' }), stream: async () => { throw new Error('internal error (500)'); } });
    await expect(openStreamWithFailover({ prompt: 'p' })).rejects.toThrow('internal error (500)');
  });

  it('skips candidates that do not implement stream()', async () => {
    process.env.AI_PROVIDER = 'text-only';
    registerProvider({ id: 'text-only', generate: async () => ({ text: '' }) }); // no stream
    const stream = new ReadableStream({ start(c) { c.close(); } });
    registerProvider({ id: 'openai', generate: async () => ({ text: '' }), stream: async () => stream });
    const res = await openStreamWithFailover({ prompt: 'p' });
    expect(res.providerId).toBe('openai');
  });
});

describe('generateWithFailover — resilience paths', () => {
  it('moves from an OpenAI quota error to Gemini immediately', async () => {
    process.env.AI_PROVIDER = 'openai';
    let openaiCalls = 0;
    let geminiCalls = 0;
    registerProvider({
      id: 'openai',
      generate: async () => {
        openaiCalls += 1;
        throw new Error('Rate limited (429): insufficient_quota');
      },
    });
    registerProvider({
      id: 'gemini',
      generate: async () => {
        geminiCalls += 1;
        return { text: 'gemini-ok' };
      },
    });

    const result = await generateWithFailover({ prompt: 'p' });

    expect(result.providerId).toBe('gemini');
    expect(result.text).toBe('gemini-ok');
    expect(openaiCalls).toBe(1);
    expect(geminiCalls).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('logs provider, duration, and outcome for each generation attempt', async () => {
    process.env.AI_PROVIDER = 'openai';
    registerProvider({
      id: 'gemini',
      generate: async () => { throw new Error('Gemini unavailable'); },
    });
    registerProvider({
      id: 'openai',
      generate: async () => ({ text: 'secondary-ok' }),
    });

    const result = await generateWithFailover({
      prompt: 'p',
      preferredProviderId: 'gemini',
    });

    expect(result.providerId).toBe('openai');
    expect(logEvent).toHaveBeenCalledWith('ai_generate_attempt_failed', expect.objectContaining({
      provider: 'gemini',
      attempt: 1,
      duration_ms: expect.any(Number),
      error: 'Gemini unavailable',
    }), 'warn');
    expect(logEvent).toHaveBeenCalledWith('ai_generate_attempt_succeeded', expect.objectContaining({
      provider: 'openai',
      attempt: 2,
      duration_ms: expect.any(Number),
      error: null,
    }));
  });

  it('fails over immediately after a transient failure without retrying that provider', async () => {
    process.env.AI_PROVIDER = 'primary';
    let calls = 0;
    registerProvider({
      id: 'primary',
      generate: async () => {
        calls++;
        throw new Error('internal error (500)');
      },
    });
    registerProvider({ id: 'openai', generate: async () => ({ text: 'secondary-ok', totalTokens: 1 }) });

    const result = await generateWithFailover({ prompt: 'p' });
    expect(result.text).toBe('secondary-ok');
    expect(result.providerId).toBe('openai');
    expect(calls).toBe(1);
  });

  it('fails over to the secondary provider when primary keeps failing', async () => {
    process.env.AI_PROVIDER = 'primary';
    let primaryCalls = 0;
    registerProvider({
      id: 'primary',
      generate: async () => {
        primaryCalls++;
        throw new Error('Anthropic request timed out');
      },
    });
    registerProvider({ id: 'openai', generate: async () => ({ text: 'from-secondary' }) });

    const result = await generateWithFailover({ prompt: 'p' });
    expect(result.text).toBe('from-secondary');
    expect(result.providerId).toBe('openai');
    expect(primaryCalls).toBe(1);
  });

  it('does NOT waste retries on non-transient errors — fails over immediately', async () => {
    process.env.AI_PROVIDER = 'broken-auth';
    let calls = 0;
    registerProvider({
      id: 'broken-auth',
      generate: async () => {
        calls++;
        throw new Error('Authentication failed (401)');
      },
    });
    registerProvider({ id: 'openai', generate: async () => ({ text: 'secondary-ok' }) });

    const result = await generateWithFailover({ prompt: 'p' });
    expect(result.providerId).toBe('openai');
    expect(calls).toBe(1);
  });

  it('does NOT retry a rate-limited provider before moving to the next provider', async () => {
    process.env.AI_PROVIDER = 'rate-limited';
    let primaryCalls = 0;
    registerProvider({
      id: 'rate-limited',
      generate: async () => {
        primaryCalls++;
        throw new Error('Rate limited (429): insufficient_quota');
      },
    });
    registerProvider({ id: 'openai', generate: async () => ({ text: 'secondary-ok' }) });

    const result = await generateWithFailover({ prompt: 'p' });
    expect(result.providerId).toBe('openai');
    expect(result.text).toBe('secondary-ok');
    expect(primaryCalls).toBe(1);
  });

  it('throws the last error when every provider fails (handoff stays the last resort)', async () => {
    process.env.AI_PROVIDER = 'a';
    registerProvider({ id: 'a', generate: async () => { throw new Error('Rate limited (429)'); } });
    registerProvider({ id: 'b', generate: async () => { throw new Error('internal error (500)'); } });

    await expect(generateWithFailover({ prompt: 'p' })).rejects.toThrow('internal error (500)');
  });
});
