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
    expect(mocks.generate).toHaveBeenCalledWith(expect.objectContaining({ responseFormat: 'json' }));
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
