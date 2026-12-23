import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  getGa4Summary: vi.fn(),
  Ga4ReadError: class extends Error {
    constructor(readonly stage: string, message: string) {
      super(message);
    }
  },
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: mocks.requirePlatformAdmin,
}));

vi.mock('@/lib/services/googleGa4', () => ({
  Ga4ReadError: mocks.Ga4ReadError,
  getGa4Summary: mocks.getGa4Summary,
}));

import { GET } from '@/app/api/admin/analytics/ga4/route';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requirePlatformAdmin.mockResolvedValue({ ok: true, status: 200 });
  mocks.getGa4Summary.mockResolvedValue({
    propertyId: '571217040',
    activeUsers: 12,
    sessions: 34,
    screenPageViews: 56,
  });
});

describe('GET /api/admin/analytics/ga4', () => {
  it('rejects unauthenticated platform users', async () => {
    mocks.requirePlatformAdmin.mockResolvedValue({ ok: false, status: 401 });
    const res = await GET(new Request('https://x.test/api/admin/analytics/ga4'));
    expect(res.status).toBe(401);
  });

  it('returns a read-only GA4 summary for the configured property', async () => {
    const res = await GET(new Request('https://x.test/api/admin/analytics/ga4?from=2026-12-01&to=2026-12-21'));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      data: { propertyId: '571217040', activeUsers: 12, sessions: 34, screenPageViews: 56 },
    });
    expect(mocks.getGa4Summary).toHaveBeenCalledWith('2026-12-01', '2026-12-21');
  });

  it('preserves the original error while reporting the failed read stage', async () => {
    const message = 'Request had insufficient authentication scopes.';
    mocks.getGa4Summary.mockRejectedValue(new mocks.Ga4ReadError('ga4_data_api', message));
    const res = await GET(new Request('https://x.test/api/admin/analytics/ga4'));

    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({
      error: 'GA4_READ_FAILED',
      stage: 'ga4_data_api',
      message,
    });
  });
});
