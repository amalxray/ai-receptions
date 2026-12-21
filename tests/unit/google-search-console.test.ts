import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getOAuthClient: vi.fn(),
  query: vi.fn(),
}));

vi.mock('@/lib/services/googleSearchConsoleOAuth', () => ({
  getSearchConsoleOAuthClient: mocks.getOAuthClient,
}));

vi.mock('googleapis', () => ({
  google: {
    webmasters: vi.fn(() => ({
      searchanalytics: {
        query: mocks.query,
      },
    })),
  },
}));

import {
  getSearchConsoleSummary,
  validateSearchConsoleDateRange,
} from '@/lib/services/googleSearchConsole';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthClient.mockResolvedValue({ type: 'oauth-client' });
  mocks.query
    .mockResolvedValueOnce({
      data: {
        rows: [{
          keys: ['dental appointment'],
          clicks: 12,
          impressions: 100,
          ctr: 0.12,
          position: 3.5,
        }],
      },
    })
    .mockResolvedValueOnce({
      data: {
        rows: [{
          keys: ['https://www.dentairec.com/'],
          clicks: 12,
          impressions: 100,
          ctr: 0.12,
          position: 3.5,
        }],
      },
    })
    .mockResolvedValueOnce({
      data: {
        rows: [{
          keys: ['2026-12-21'],
          clicks: 12,
          impressions: 100,
          ctr: 0.12,
          position: 3.5,
        }],
      },
    });
});

describe('Search Console read service', () => {
  it('rejects invalid and oversized date ranges', () => {
    expect(() => validateSearchConsoleDateRange('bad', '2026-12-21')).toThrow('INVALID_DATE_RANGE');
    expect(() => validateSearchConsoleDateRange('2024-12-21', '2026-12-21')).toThrow('DATE_RANGE_TOO_LARGE');
  });

  it('returns daily, query, page and totals for the Dentairec property', async () => {
    const result = await getSearchConsoleSummary('2026-12-15', '2026-12-21', 25);
    expect(result.property).toBe('https://www.dentairec.com/');
    expect(result.totals).toEqual({
      clicks: 12,
      impressions: 100,
      ctr: 0.12,
      position: 3.5,
    });
    expect(result.queries[0]?.query).toBe('dental appointment');
    expect(result.pages[0]?.page).toBe('https://www.dentairec.com/');
    expect(result.daily[0]?.date).toBe('2026-12-21');
  });

  it('handles empty rows', async () => {
    mocks.query
      .mockReset()
      .mockResolvedValue({ data: { rows: [] } });
    const result = await getSearchConsoleSummary('2026-12-15', '2026-12-21');
    expect(result.queries).toEqual([]);
    expect(result.pages).toEqual([]);
    expect(result.daily).toEqual([]);
    expect(result.totals.clicks).toBe(0);
  });

  it('maps Google API permission errors for route diagnostics', async () => {
    mocks.query
      .mockReset()
      .mockRejectedValue({
        status: 403,
        response: {
          status: 403,
          data: {
            error: {
              code: 403,
              status: 'PERMISSION_DENIED',
              details: [{ reason: 'PERMISSION_DENIED' }],
            },
          },
        },
      });

    await expect(
      getSearchConsoleSummary('2026-12-15', '2026-12-21'),
    ).rejects.toMatchObject({
      name: 'SearchConsoleReadError',
      code: 'SEARCH_CONSOLE_GOOGLE_API_ERROR',
      status: 403,
      reason: 'PERMISSION_DENIED',
    });
  });

  it('distinguishes missing OAuth credentials', async () => {
    mocks.getOAuthClient.mockResolvedValueOnce(null);
    await expect(
      getSearchConsoleSummary('2026-12-15', '2026-12-21'),
    ).rejects.toThrow('SEARCH_CONSOLE_OAUTH_NOT_CONNECTED');
  });
});
