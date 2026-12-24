import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  from: vi.fn(),
  getActivationRetentionSummary: vi.fn(),
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: mocks.requirePlatformAdmin,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: mocks.from },
}));
vi.mock('@/lib/services/activationRetention', () => ({
  getActivationRetentionSummary: mocks.getActivationRetentionSummary,
}));

import { GET, POST } from '@/app/api/admin/growth-intelligence/route';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requirePlatformAdmin.mockResolvedValue({ ok: true, admin: { role: 'owner' } });
  mocks.getActivationRetentionSummary.mockResolvedValue({ stages: [], retention: {}, acquisitionSources: [] });
});

describe('admin growth acquisition API', () => {
  it('rejects non-platform-admin callers', async () => {
    mocks.requirePlatformAdmin.mockResolvedValue({ ok: false, status: 403 });
    const response = await GET(new Request('http://localhost/api/admin/growth-intelligence'));
    expect(response.status).toBe(403);
    expect(mocks.getActivationRetentionSummary).not.toHaveBeenCalled();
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
      data: {
        opportunities: [],
        visibility_checks: [],
        acquisition_runs: [],
        activation_retention: { stages: [], retention: {}, acquisitionSources: [] },
      },
    });
  });

  it('passes the event-backed unique-clinic funnel and history coverage to Growth Intelligence', async () => {
    const emptyQuery = () => ({
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
    });
    mocks.from
      .mockReturnValueOnce(emptyQuery())
      .mockReturnValueOnce(emptyQuery())
      .mockReturnValueOnce(emptyQuery());
    const eventBackedSummary = {
      stages: [{ key: 'clinic_registered', count: 2, rate: 100, notObserved: 0, conversionFromPrevious: null, notObservedFromPrevious: null }],
      milestoneHistory: {
        totalClinicRecords: 4,
        registrationsWithEvent: 2,
        clinicsWithoutRegistrationEvent: 2,
        milestoneClinicsWithoutRegistrationEvent: 0,
      },
      retention: { returned: 0, returnedRate: 0, inactive: 0, inactiveRate: 0 },
      acquisitionSources: [],
    };
    mocks.getActivationRetentionSummary.mockResolvedValue(eventBackedSummary);

    const response = await GET(new Request('http://localhost/api/admin/growth-intelligence'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.activation_retention).toEqual(eventBackedSummary);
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
