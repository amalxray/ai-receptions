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

const originalEnv = process.env.AI_PROVIDER;

beforeEach(() => {
  clearProviders();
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

  it('never routes activity-specific requests through another activity or a generic provider', () => {
    process.env.AI_PROVIDER = 'openai';
    registerProvider({ id: 'openai', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'gemini-dental', activityType: 'clinic', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'gemini-imaging', activityType: 'imaging_center', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'gemini-lab', activityType: 'dental_lab', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'groq-dental', activityType: 'clinic', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'groq-imaging', activityType: 'imaging_center', generate: async () => ({ text: '' }) });
    registerProvider({ id: 'groq-lab', activityType: 'dental_lab', generate: async () => ({ text: '' }) });

    const imagingRoute = getActivityProviderRoute('imaging_center');
    expect(imagingRoute).toEqual({
      primaryProviderId: 'gemini-imaging',
      allowedProviderIds: ['gemini-imaging', 'groq-imaging'],
      keyEnvNames: ['GEMINI_API_KEY_IMAGING', 'GROQ_API_KEY_IMAGING'],
    });
    expect(failoverCandidates(
      imagingRoute.primaryProviderId,
      imagingRoute.allowedProviderIds,
      'imaging_center',
    ).map((candidate) => candidate.id)).toEqual(['gemini-imaging', 'groq-imaging']);
    expect(getActivityProviderRoute('dental_lab').primaryProviderId).toBe('groq-lab');
  });

  it('falls back from imaging Gemini to imaging Groq without changing the imaging prompt', async () => {
    process.env.AI_PROVIDER = 'openai';
    const imagingPrompt = buildPrompt(null, 'أريد بانوراما وCT', [], [], undefined, {
      activityType: 'imaging_center',
    });
    let receivedPrompt = '';
    let dentalFallbackCalls = 0;
    registerProvider({
      id: 'gemini-imaging',
      activityType: 'imaging_center',
      generate: async () => { throw new Error('Authentication failed (403)'); },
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
  });

  it('opens the same-activity Groq stream when the Gemini stream handshake fails', async () => {
    process.env.AI_PROVIDER = 'openai';
    const dentalPrompt = buildPrompt(null, 'لدي ألم وأريد تنظيف الأسنان', [], [], undefined, {
      activityType: 'clinic',
    });
    let receivedPrompt = '';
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
      stream: async () => { throw new Error('Authentication failed (403)'); },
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
