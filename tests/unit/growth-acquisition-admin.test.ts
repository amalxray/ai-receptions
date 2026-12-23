import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: mocks.requirePlatformAdmin,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: mocks.from },
}));

import { GET, POST } from '@/app/api/admin/growth-intelligence/route';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requirePlatformAdmin.mockResolvedValue({ ok: true, admin: { role: 'owner' } });
});

describe('admin growth acquisition API', () => {
  it('rejects non-platform-admin callers', async () => {
    mocks.requirePlatformAdmin.mockResolvedValue({ ok: false, status: 403 });
    const response = await GET(new Request('http://localhost/api/admin/growth-intelligence'));
    expect(response.status).toBe(403);
  });

  it('returns opportunities and visibility checks only to authorized admins', async () => {
    const opportunityQuery = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
    };
    const checkQuery = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
    };
    const runQuery = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
    };
    mocks.from
      .mockReturnValueOnce(opportunityQuery)
      .mockReturnValueOnce(checkQuery)
      .mockReturnValueOnce(runQuery);

    const response = await GET(new Request('http://localhost/api/admin/growth-intelligence'));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      data: { opportunities: [], visibility_checks: [], acquisition_runs: [] },
    });
  });

  it('validates the POST batch and rejects a missing query', async () => {
    const response = await POST(new Request('http://localhost/api/admin/growth-intelligence', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify([{ country: 'SA' }]),
    }));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.data.inserted).toBe(0);
    expect(payload.data.errors[0].row).toBe(1);
  });
});
