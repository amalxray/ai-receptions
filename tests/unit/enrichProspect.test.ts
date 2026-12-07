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

function serperResponse(value: unknown) {
  return new Response(JSON.stringify(value), { status: 200 });
}

function providerResult(value: Record<string, unknown>) {
  mocks.generate.mockResolvedValue({ text: JSON.stringify(value) });
}

describe('enrichProspect', () => {
  beforeEach(() => {
    vi.stubEnv('SERPER_API_KEY', 'test-serper-key');
    mocks.ensureAIProviders.mockReset();
    mocks.generate.mockReset();
    mocks.fetch.mockReset().mockImplementation(() => Promise.resolve(serperResponse(searchResults)));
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
    const requestBodies = mocks.fetch.mock.calls.map(([, options]) => JSON.parse(String(options.body)));
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    expect(mocks.fetch).toHaveBeenCalledWith(
      'https://google.serper.dev/search',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-API-KEY': 'test-serper-key' }),
      }),
    );
    expect(requestBodies).toEqual([
      {
        q: '"Smile Dental" "نابلس" هاتف OR جوال OR رقم',
        gl: 'ps',
        hl: 'ar',
        num: 20,
      },
      {
        q: '"Smile Dental" "Nablus" phone OR email OR contact',
        gl: 'ps',
        hl: 'en',
        num: 20,
      },
      {
        q: 'Smile Dental Nablus',
        type: 'places',
        gl: 'ps',
        hl: 'ar',
      },
    ]);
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
    mocks.fetch.mockImplementation(() => Promise.resolve(serperResponse({ organic: [] })));

    await expect(enrichProspect({ clinic_name: 'Unknown', city: 'Nablus' })).resolves.toBeNull();
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('deduplicates across searches and prefers an official Google Maps phone', async () => {
    mocks.fetch.mockImplementation((_url: string, options: RequestInit) => {
      const requestBody = JSON.parse(String(options.body)) as { type?: string; hl?: string };
      if (requestBody.type === 'places') {
        return Promise.resolve(serperResponse({
          places: [{
            title: 'Smile Dental',
            address: 'Rafidia, Nablus, Palestine',
            phoneNumber: '+970 59 777 1122',
            website: 'https://smile.example.test',
            cid: '12345',
          }],
        }));
      }

      return Promise.resolve(serperResponse({
        organic: [{
          title: 'Smile Dental',
          link: 'https://smile.example.test/contact',
          snippet: `${requestBody.hl} contact details`,
        }],
      }));
    });
    mocks.generate.mockResolvedValueOnce({
      text: JSON.stringify({
        phone: '+970 59 000 0000',
        email: null,
        website: null,
        source_url: null,
        confidence: 0.9,
      }),
    });

    await expect(enrichProspect({
      clinic_name: 'Smile Dental',
      city: 'Nablus',
      country: 'PS',
    })).resolves.toMatchObject({
      phone: '+970 59 777 1122',
      sourceUrl: 'https://www.google.com/maps?cid=12345',
    });

    const prompt = String(mocks.generate.mock.calls[0][0].prompt);
    const resultsJson = prompt.split('نتائج البحث: ')[1];
    const passedResults = JSON.parse(resultsJson) as Array<Record<string, unknown>>;
    expect(passedResults).toHaveLength(1);
    expect(passedResults[0]).toMatchObject({
      source: 'places',
      phone: '+970 59 777 1122',
    });
  });

  it('caps the merged search results at fifteen', async () => {
    mocks.fetch.mockImplementation((_url: string, options: RequestInit) => {
      const requestBody = JSON.parse(String(options.body)) as { type?: string };
      if (requestBody.type === 'places') {
        return Promise.resolve(serperResponse({
          places: Array.from({ length: 20 }, (_, index) => ({
            title: `Dental Clinic ${index + 1}`,
            address: 'Nablus, Palestine',
            phoneNumber: `+970 59 123 4${String(index).padStart(3, '0')}`,
            cid: String(index + 1),
          })),
        }));
      }

      return Promise.resolve(serperResponse({
        organic: Array.from({ length: 20 }, (_, index) => ({
          title: `Website ${index + 1}`,
          link: `https://clinic-${index + 1}.example.test`,
          snippet: 'Nablus dental clinic',
        })),
      }));
    });
    providerResult({
      phone: '+970 59 123 4567',
      email: null,
      website: null,
      source_url: null,
      confidence: 0.8,
    });

    await enrichProspect({ clinic_name: 'Smile Dental', city: 'Nablus', country: 'PS' });

    const prompt = String(mocks.generate.mock.calls[0][0].prompt);
    const passedResults = JSON.parse(prompt.split('نتائج البحث: ')[1]) as Array<Record<string, unknown>>;
    expect(passedResults).toHaveLength(15);
    expect(passedResults.map((result) => result.source)).toEqual(Array(15).fill('places'));
  });

  it('rejects results that clearly belong to a different city', async () => {
    mocks.fetch.mockImplementation((_url: string, options: RequestInit) => {
      const requestBody = JSON.parse(String(options.body)) as { type?: string };
      return Promise.resolve(requestBody.type === 'places'
        ? serperResponse({
          places: [{
            title: 'Smile Dental',
            address: 'Gaza City, Palestine',
            phoneNumber: '+970 59 777 1122',
            cid: 'gaza-place',
          }],
        })
        : serperResponse({
          organic: [{
            title: 'Smile Dental',
            link: 'https://smile.example.test/contact',
            snippet: 'Located in Gaza City',
          }],
        }));
    });

    await expect(enrichProspect({
      clinic_name: 'Smile Dental',
      city: 'Nablus',
      country: 'PS',
    })).resolves.toBeNull();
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
    expect(setTimeoutSpy.mock.calls.map(([, delay]) => delay)).toEqual([
      10_000, 10_000, 10_000, 2_000, 4_000, 8_000,
    ]);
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
