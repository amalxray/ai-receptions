import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  getSearchConsoleSummary: vi.fn(),
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: mocks.requirePlatformAdmin,
}));

vi.mock('@/lib/services/googleSearchConsole', () => ({
  getSearchConsoleSummary: mocks.getSearchConsoleSummary,
}));

import { GET } from '@/app/api/admin/seo/search-console/route';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requirePlatformAdmin.mockResolvedValue({ ok: true, status: 200 });
  mocks.getSearchConsoleSummary.mockResolvedValue({
    property: 'https://www.dentairec.com/',
    startDate: '2026-12-15',
    endDate: '2026-12-21',
    totals: { clicks: 12, impressions: 100, ctr: 0.12, position: 3.5 },
    queries: [],
    pages: [],
    daily: [],
  });
});

describe('GET /api/admin/seo/search-console', () => {
  it('rejects non-owner/admin users', async () => {
    mocks.requirePlatformAdmin.mockResolvedValue({ ok: false, status: 403 });
    const res = await GET(new Request('https://x.test/api/admin/seo/search-console'));
    expect(res.status).toBe(403);
  });

  it('rejects invalid limits', async () => {
    const res = await GET(new Request('https://x.test/api/admin/seo/search-console?limit=abc'));
    expect(res.status).toBe(400);
  });

  it('passes validated date range and limit to Search Console', async () => {
    const res = await GET(new Request(
      'https://x.test/api/admin/seo/search-console?from=2026-12-15&to=2026-12-21&limit=10',
    ));
    expect(res.status).toBe(200);
    expect(mocks.getSearchConsoleSummary).toHaveBeenCalledWith('2026-12-15', '2026-12-21', 10);
    await expect(res.json()).resolves.toMatchObject({
      data: {
        startDate: '2026-12-15',
        endDate: '2026-12-21',
        totals: { clicks: 12, impressions: 100 },
      },
    });
  });

  it('returns a clear OAuth not-connected response', async () => {
    mocks.getSearchConsoleSummary.mockRejectedValueOnce(
      new Error('SEARCH_CONSOLE_OAUTH_NOT_CONNECTED'),
    );
    const res = await GET(new Request(
      'https://x.test/api/admin/seo/search-console?from=2026-12-15&to=2026-12-21',
    ));
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toMatchObject({
      error: 'SEARCH_CONSOLE_OAUTH_NOT_CONNECTED',
      message: expect.stringContaining('تفويض'),
    });
  });
});
