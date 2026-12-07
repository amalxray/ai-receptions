import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('node:dns/promises', () => ({ lookup: mocks.lookup }));
vi.mock('node-fetch', () => ({ default: mocks.fetch }));

import { fetchPage } from '@/lib/services/prospecting/pageFetcher';

function response(
  html: string,
  options: { status?: number; contentType?: string; location?: string } = {},
) {
  const headers = new Map<string, string>();
  if (options.contentType) headers.set('content-type', options.contentType);
  if (options.location) headers.set('location', options.location);
  headers.set('content-length', String(Buffer.byteLength(html)));
  return {
    status: options.status ?? 200,
    ok: (options.status ?? 200) >= 200 && (options.status ?? 200) < 300,
    headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
    body: Readable.from([Buffer.from(html)]),
  };
}

describe('fetchPage', () => {
  beforeEach(() => {
    mocks.lookup.mockReset().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    mocks.fetch.mockReset().mockResolvedValue(response(
      `<html><body>${'A dental clinic in Nablus. '.repeat(8)}<script>secret()</script><style>.x{}</style></body></html>`,
      { contentType: 'text/html; charset=utf-8' },
    ));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('fetches HTML and returns visible text without scripts or styles', async () => {
    await expect(fetchPage('https://clinic.example.com/contact')).resolves.toMatchObject({
      html: expect.stringContaining('<script>secret()</script>'),
      text: expect.stringContaining('A dental clinic in Nablus.'),
    });

    const text = (await fetchPage('https://clinic.example.com/contact'))?.text ?? '';
    expect(text).not.toContain('secret');
    expect(text).not.toContain('.x{}');
    expect(mocks.fetch).toHaveBeenCalledWith(
      'https://clinic.example.com/contact',
      expect.objectContaining({ redirect: 'manual', method: 'GET' }),
    );
  });

  it.each([
    'http://127.0.0.1/admin',
    'http://[::1]/admin',
  ])('rejects private address URLs before fetching: %s', async (url) => {
    await expect(fetchPage(url)).resolves.toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('rejects a public hostname that resolves to a private address', async () => {
    mocks.lookup.mockResolvedValue([{ address: '10.0.0.8', family: 4 }]);

    await expect(fetchPage('https://clinic.example.com')).resolves.toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each([
    { address: 'fd00::1', family: 6 },
    { address: '::ffff:127.0.0.1', family: 6 },
  ])('rejects private IPv6 DNS answers: $address', async (address) => {
    mocks.lookup.mockResolvedValue([address]);

    await expect(fetchPage('https://clinic.example.com')).resolves.toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('revalidates redirect targets before following them', async () => {
    mocks.fetch.mockResolvedValueOnce(response('', {
      status: 302,
      location: 'http://127.0.0.1/admin',
    }));

    await expect(fetchPage('https://clinic.example.com')).resolves.toBeNull();
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it('returns null when the request exceeds the timeout', async () => {
    vi.useFakeTimers();
    mocks.fetch.mockImplementation((_url: string, options: { signal: AbortSignal }) => (
      new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      })
    ));

    const result = fetchPage('https://clinic.example.com');
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(result).resolves.toBeNull();
  });

  it('returns null for JavaScript-heavy pages with little visible text', async () => {
    mocks.fetch.mockResolvedValue(response('<html><body><div id="app"></div></body></html>', {
      contentType: 'text/html',
    }));

    await expect(fetchPage('https://clinic.example.com')).resolves.toBeNull();
  });
});
