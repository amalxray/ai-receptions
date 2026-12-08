import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  fetchPage: vi.fn(),
  openAICompletion: vi.fn(),
}));

vi.mock('@/lib/services/prospecting/pageFetcher', () => ({
  fetchPage: mocks.fetchPage,
}));

vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: { completions: { create: mocks.openAICompletion } },
  })),
}));

import { researchClinic } from '@/lib/services/prospecting/researchAgent';

function serperResponse(value: unknown) {
  return new Response(JSON.stringify(value), { status: 200 });
}

function openAIResult(value: unknown) {
  mocks.openAICompletion.mockResolvedValue({
    choices: [{ message: { content: JSON.stringify(value) } }],
  });
}

describe('researchClinic', () => {
  beforeEach(() => {
    vi.stubEnv('SERPER_API_KEY', 'test-serper-key');
    vi.stubEnv('OPENAI_API_KEY', 'test-openai-key');
    mocks.fetch.mockReset().mockImplementation((url: string) => {
      return Promise.resolve(new URL(url).pathname.endsWith('/places')
        ? serperResponse({ places: [] })
        : serperResponse({
          organic: [{
            title: 'Smile Dental Nablus',
            link: 'https://smile.example.com/contact',
            snippet: 'Dental clinic contact page in Nablus',
          }],
        }));
    });
    mocks.fetchPage.mockReset().mockResolvedValue({
      html: '<html><body>Contact the clinic through the listed channels.</body></html>',
      text: 'Smile Dental is a dental clinic in Nablus. ' + 'Contact the clinic through the listed channels. '.repeat(4),
    });
    mocks.openAICompletion.mockReset();
    vi.stubGlobal('fetch', mocks.fetch);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('runs Arabic, English, and Places searches, then uses GPT-4o-mini JSON output', async () => {
    openAIResult({
      phone: '+972 59-762-0096',
      email: 'info@smile.example.com',
      website: 'https://smile.example.com',
      confidence: 0.88,
    });

    await expect(researchClinic({
      clinic_name: 'Smile Dental',
      city: 'Nablus',
      country: 'PS',
    })).resolves.toEqual({
      phone: '+972 59-762-0096',
      email: 'info@smile.example.com',
      website: 'https://smile.example.com',
      source: 'https://smile.example.com/contact',
      confidence: 0.88,
    });

    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    const requestPairs = mocks.fetch.mock.calls.map(([url, options]) => ({
      endpoint: new URL(url).pathname,
      body: JSON.parse(String(options.body)) as Record<string, unknown>,
    }));
    const searchRequests = requestPairs.filter((request) => request.endpoint === '/search');
    const placesRequest = requestPairs.find((request) => request.endpoint === '/places');
    expect(searchRequests).toHaveLength(2);
    expect(searchRequests.map((request) => request.body)).toEqual(expect.arrayContaining([
      expect.objectContaining({ hl: 'ar', gl: 'ps', num: 10 }),
      expect.objectContaining({ hl: 'en', gl: 'ps', num: 10 }),
    ]));
    expect(placesRequest?.body).toEqual({
      q: 'Smile Dental Nablus',
      gl: 'ps',
      hl: 'ar',
    });
    expect(requestPairs.every((request) => !('type' in request.body))).toBe(true);
    expect(mocks.fetchPage).toHaveBeenCalledWith('https://smile.example.com/contact');
    expect(mocks.openAICompletion).toHaveBeenCalledWith(expect.objectContaining({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
    }));
  });

  it('deduplicates search links and visits no more than three unique pages', async () => {
    mocks.fetch.mockImplementation((url: string, options: RequestInit) => {
      const request = JSON.parse(String(options.body)) as { hl?: string };
      if (new URL(url).pathname.endsWith('/places')) return Promise.resolve(serperResponse({ places: [] }));
      return Promise.resolve(serperResponse({
        organic: request.hl === 'ar'
          ? [
            { title: 'Clinic One', link: 'https://one.example.com', snippet: 'Nablus' },
            { title: 'Clinic Two', link: 'https://two.example.com', snippet: 'Nablus' },
            { title: 'Clinic Three', link: 'https://three.example.com', snippet: 'Nablus' },
          ]
          : [
            { title: 'Clinic One', link: 'https://one.example.com/', snippet: 'Nablus' },
            { title: 'Clinic Four', link: 'https://four.example.com', snippet: 'Nablus' },
          ],
      }));
    });
    mocks.fetchPage.mockResolvedValue(null);

    await expect(researchClinic({ clinic_name: 'Clinic', city: 'Nablus' })).resolves.toBeNull();
    expect(mocks.fetchPage).toHaveBeenCalledTimes(3);
    expect(mocks.openAICompletion).not.toHaveBeenCalled();
  });

  it('rejects search results that belong to a different city', async () => {
    mocks.fetch.mockImplementation((url: string, options: RequestInit) => {
      return Promise.resolve(new URL(url).pathname.endsWith('/places')
        ? serperResponse({ places: [{ title: 'Clinic', address: 'Gaza City', phoneNumber: '+970 59 123 4567' }] })
        : serperResponse({
          organic: [{
            title: 'Clinic in Gaza',
            link: 'https://gaza.example.com',
            snippet: 'Located in Gaza City',
          }],
        }));
    });

    await expect(researchClinic({
      clinic_name: 'Clinic',
      city: 'Nablus',
      country: 'PS',
    })).resolves.toBeNull();
    expect(mocks.fetchPage).not.toHaveBeenCalled();
    expect(mocks.openAICompletion).not.toHaveBeenCalled();
  });

  it('identifies the Serper endpoint when a request is rejected', async () => {
    mocks.fetch.mockImplementation((url: string) => Promise.resolve(
      new URL(url).pathname.endsWith('/places')
        ? new Response('Bad request', { status: 400 })
        : serperResponse({ organic: [] }),
    ));

    await expect(researchClinic({ clinic_name: 'Smile Dental', city: 'Nablus' }))
      .rejects.toThrow('فشل بحث Serper عبر places (HTTP 400).');
  });

  it('validates phone and email values returned by the model', async () => {
    openAIResult({
      phone: 'call us',
      email: 'not-an-email',
      website: 'javascript:alert(1)',
      confidence: 0.9,
    });

    await expect(researchClinic({ clinic_name: 'Smile Dental', city: 'Nablus' })).resolves.toBeNull();
  });

  it('returns direct, valid contact data from an official Places result', async () => {
    mocks.fetch.mockImplementation((url: string, options: RequestInit) => {
      return Promise.resolve(new URL(url).pathname.endsWith('/places')
        ? serperResponse({
          places: [{
            title: 'Smile Dental',
            address: 'Nablus, Palestine',
            phoneNumber: '+970 59 777 1122',
            website: 'https://smile.example.com',
            cid: '12345',
          }],
        })
        : serperResponse({ organic: [] }));
    });
    mocks.fetchPage.mockResolvedValue({
      html: '<html><body><a href="tel:+970 59 777 1122">Call</a></body></html>',
      text: 'Clinic location Nablus. ' + 'Dental clinic contact. '.repeat(5),
    });

    await expect(researchClinic({
      clinic_name: 'Smile Dental',
      city: 'Nablus',
      country: 'PS',
    })).resolves.toMatchObject({
      phone: '+970 59 777 1122',
      website: 'https://smile.example.com',
      confidence: 0.95,
    });
    expect(mocks.openAICompletion).not.toHaveBeenCalled();
  });

  it('rejects a foreign phone and retains country-mismatch review details', async () => {
    mocks.fetch.mockImplementation((url: string) => Promise.resolve(
      new URL(url).pathname.endsWith('/places')
        ? serperResponse({
          places: [{
            title: 'Smile Dental',
            address: 'Nablus, Palestine',
            phoneNumber: '+20 10 0691 3000',
            cid: '12345',
          }],
        })
        : serperResponse({ organic: [] }),
    ));

    await expect(researchClinic({
      clinic_name: 'Smile Dental',
      city: 'Nablus',
      country: 'PS',
    })).resolves.toMatchObject({
      phoneReview: {
        phone: '+20 10 0691 3000',
        country: 'EG',
        reason: 'country_mismatch',
      },
    });
    expect(mocks.openAICompletion).not.toHaveBeenCalled();
  });
});
