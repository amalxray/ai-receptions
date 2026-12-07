import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  ensureAIProviders: vi.fn(),
  generate: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('@/lib/ai/providers/registry', () => ({
  ensureAIProviders: mocks.ensureAIProviders,
}));

vi.mock('@/lib/ai/provider', () => ({
  getRegisteredProvider: vi.fn((id: string) => (
    id === 'groq' ? { id: 'groq', generate: mocks.generate } : undefined
  )),
}));

import { enrichProspect } from '@/lib/services/prospecting/enrichProspect';

const searchResults = {
  organic: [
    {
      title: 'Smile Dental',
      link: 'https://smile.example.test/contact',
      snippet: 'Phone +970 59 123 4567',
    },
  ],
};

function providerResult(value: Record<string, unknown>) {
  mocks.generate.mockResolvedValue({ text: JSON.stringify(value) });
}

describe('enrichProspect', () => {
  beforeEach(() => {
    vi.stubEnv('SERPER_API_KEY', 'test-serper-key');
    mocks.ensureAIProviders.mockReset();
    mocks.generate.mockReset();
    mocks.fetch.mockReset().mockResolvedValue(new Response(JSON.stringify(searchResults), { status: 200 }));
    vi.stubGlobal('fetch', mocks.fetch);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('finds and returns valid contact details with a search source', async () => {
    providerResult({
      phone: '+970 59 123 4567',
      email: 'info@smile.example.test',
      website: 'https://smile.example.test',
      source_url: 'https://smile.example.test/contact',
      confidence: 0.91,
    });

    await expect(enrichProspect({ clinic_name: 'Smile Dental', city: 'Nablus' })).resolves.toEqual({
      phone: '+970 59 123 4567',
      email: 'info@smile.example.test',
      website: 'https://smile.example.test',
      sourceUrl: 'https://smile.example.test/contact',
      confidence: 0.91,
    });
    expect(mocks.fetch).toHaveBeenCalledWith(
      'https://google.serper.dev/search',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-API-KEY': 'test-serper-key' }),
        body: JSON.stringify({
          q: '"Smile Dental" "Nablus" هاتف OR phone OR email',
          num: 8,
        }),
      }),
    );
    expect(mocks.generate).toHaveBeenCalledWith(expect.objectContaining({
      responseFormat: 'json',
      maxTokens: 1_000,
    }));
  });

  it('returns null when the model finds no contact information', async () => {
    providerResult({
      phone: null,
      email: null,
      website: null,
      source_url: null,
      confidence: 0.2,
    });

    await expect(enrichProspect({ clinic_name: 'Unknown', city: 'Nablus' })).resolves.toBeNull();
  });

  it('returns null when Serper has no organic results', async () => {
    mocks.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ organic: [] }), { status: 200 }));

    await expect(enrichProspect({ clinic_name: 'Unknown', city: 'Nablus' })).resolves.toBeNull();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('returns null when Groq returns invalid JSON', async () => {
    mocks.generate.mockResolvedValueOnce({ text: 'not valid json' });

    await expect(enrichProspect({ clinic_name: 'Smile Dental', city: 'Nablus' })).resolves.toBeNull();
  });

  it('extracts valid JSON when Groq wraps it in explanatory text', async () => {
    mocks.generate.mockResolvedValueOnce({
      text: 'النتيجة المطلوبة:\n{"phone":"+970 59 123 4567","email":null,"website":null,"source_url":"https://smile.example.test/contact","confidence":0.8}\nانتهى.',
    });

    await expect(enrichProspect({ clinic_name: 'Smile Dental', city: 'Nablus' })).resolves.toMatchObject({
      phone: '+970 59 123 4567',
      sourceUrl: 'https://smile.example.test/contact',
    });
  });

  it('retries Groq rate limits with the configured backoff and succeeds', async () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    mocks.generate
      .mockRejectedValueOnce(Object.assign(new Error('Rate limited during generate'), { status: 429 }))
      .mockRejectedValueOnce(new Error('Rate limited (429) during generate'))
      .mockRejectedValueOnce(new Error('Rate limited (429) during generate'))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          phone: '+970 59 123 4567',
          email: null,
          website: null,
          source_url: 'https://smile.example.test/contact',
          confidence: 0.8,
        }),
      });

    const result = enrichProspect({ clinic_name: 'Smile Dental', city: 'Nablus' });
    await vi.runAllTimersAsync();

    await expect(result).resolves.toMatchObject({ phone: '+970 59 123 4567' });
    expect(mocks.generate).toHaveBeenCalledTimes(4);
    expect(setTimeoutSpy.mock.calls.map(([, delay]) => delay)).toEqual([10_000, 2_000, 4_000, 8_000]);
    vi.useRealTimers();
  });

  it('does not retry Groq errors other than rate limits', async () => {
    mocks.generate.mockRejectedValueOnce(new Error('Groq internal error (500)'));

    await expect(enrichProspect({ clinic_name: 'Smile Dental', city: 'Nablus' }))
      .rejects.toThrow('تعذّر تحليل نتائج البحث بواسطة Groq.');
    expect(mocks.generate).toHaveBeenCalledTimes(1);
  });

  it('records a clear error after exhausting Groq rate-limit retries', async () => {
    vi.useFakeTimers();
    mocks.generate.mockRejectedValue(new Error('Rate limited (429) during generate'));

    const result = enrichProspect({ clinic_name: 'Smile Dental', city: 'Nablus' });
    const rejection = expect(result).rejects.toThrow('تجاوزت طلبات Groq حد المعدل بعد إعادة المحاولة.');
    await vi.runAllTimersAsync();

    await rejection;
    expect(mocks.generate).toHaveBeenCalledTimes(4);
    vi.useRealTimers();
  });

  it('rejects invalid phone, email, and non-http website values', async () => {
    providerResult({
      phone: 'call us',
      email: 'not-an-email',
      website: 'javascript:alert(1)',
      source_url: 'https://smile.example.test/contact',
      confidence: 0.8,
    });

    await expect(enrichProspect({ clinic_name: 'Smile Dental', city: 'Nablus' })).resolves.toBeNull();
  });
});
