import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorizeClinicRequest: vi.fn(),
  from: vi.fn(),
  recordGrowthMilestoneEvent: vi.fn(),
  existing: null as null | { id: string; ai_reception_enabled: boolean | null },
  updated: {} as Record<string, unknown>,
}));

vi.mock('@/lib/services/clinicAuthorization', () => ({
  authorizeClinicRequest: mocks.authorizeClinicRequest,
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock('@/lib/analytics/growthMilestoneEvents', () => ({
  recordGrowthMilestoneEvent: mocks.recordGrowthMilestoneEvent,
}));

import { PUT } from './route';

const clinicId = '11111111-1111-4111-8111-111111111111';

function request(body: Record<string, unknown>) {
  return new Request(`http://localhost/api/clinic/ai-settings?clinic_id=${clinicId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true });
  mocks.existing = { id: 'settings-1', ai_reception_enabled: true };
  mocks.updated = { id: 'settings-1', ai_reception_enabled: true };
  mocks.recordGrowthMilestoneEvent.mockResolvedValue(true);
  mocks.from.mockImplementation(() => {
    const chain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'is', 'update', 'insert']) chain[method] = vi.fn(() => chain);
    chain.maybeSingle = vi.fn(async () => ({ data: mocks.existing, error: null }));
    chain.single = vi.fn(async () => ({ data: mocks.updated, error: null }));
    return chain;
  });
});

describe('clinic AI reception toggle', () => {
  it('records the milestone only on a false-to-true transition', async () => {
    mocks.existing = { id: 'settings-1', ai_reception_enabled: false };
    mocks.updated = { id: 'settings-1', ai_reception_enabled: true };

    const response = await PUT(request({ ai_reception_enabled: true }));

    expect(response.status).toBe(200);
    expect(mocks.recordGrowthMilestoneEvent).toHaveBeenCalledTimes(1);
    expect(mocks.recordGrowthMilestoneEvent).toHaveBeenCalledWith({
      clinicId,
      eventType: 'ai_reception_enabled',
    });
  });

  it('does not record the milestone when reception is disabled', async () => {
    mocks.existing = { id: 'settings-1', ai_reception_enabled: true };
    mocks.updated = { id: 'settings-1', ai_reception_enabled: false };

    const response = await PUT(request({ ai_reception_enabled: false }));

    expect(response.status).toBe(200);
    expect(mocks.recordGrowthMilestoneEvent).not.toHaveBeenCalled();
  });

  it('does not record the milestone when another setting changes', async () => {
    mocks.existing = { id: 'settings-1', ai_reception_enabled: false };
    mocks.updated = { id: 'settings-1', ai_reception_enabled: false, tone: 'warm' };

    const response = await PUT(request({ tone: 'warm' }));

    expect(response.status).toBe(200);
    expect(mocks.recordGrowthMilestoneEvent).not.toHaveBeenCalled();
  });
});
