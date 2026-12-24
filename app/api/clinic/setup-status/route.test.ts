import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorizeClinicRequest: vi.fn(),
  from: vi.fn(),
  recordGrowthMilestoneEvent: vi.fn(),
}));

vi.mock('@/lib/services/clinicAuthorization', () => ({ authorizeClinicRequest: mocks.authorizeClinicRequest }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock('@/lib/analytics/growthMilestoneEvents', () => ({
  recordGrowthMilestoneEvent: mocks.recordGrowthMilestoneEvent,
}));

import { GET } from './route';

const clinicId = '11111111-1111-4111-8111-111111111111';

function setupDatabase(ready: boolean) {
  mocks.from.mockImplementation((table: string) => {
    const chain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'is', 'in']) chain[method] = vi.fn(() => chain);
    chain.single = vi.fn(async () => ({
      data: ready ? { name: 'Clinic', phone: 'private', address: 'private' } : { name: 'Clinic', phone: null, address: null },
      error: null,
    }));
    const rows = table === 'providers' && ready ? [{ id: 'provider-1' }]
      : table === 'clinic_services' && ready ? [{ id: 'service-1' }]
        : table === 'provider_schedules' && ready ? [{ provider_id: 'provider-1' }]
          : [];
    chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({ data: rows, error: null }).then(resolve, reject);
    return chain;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true });
});

describe('GET /api/clinic/setup-status growth milestone', () => {
  it('records completion only after every setup check passes', async () => {
    setupDatabase(true);

    const response = await GET(new Request(`http://localhost/api/clinic/setup-status?clinic_id=${clinicId}`));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { ready: true } });
    expect(mocks.recordGrowthMilestoneEvent).toHaveBeenCalledWith({
      clinicId,
      eventType: 'clinic_setup_completed',
    });
  });

  it('does not record completion for an incomplete clinic', async () => {
    setupDatabase(false);

    const response = await GET(new Request(`http://localhost/api/clinic/setup-status?clinic_id=${clinicId}`));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { ready: false } });
    expect(mocks.recordGrowthMilestoneEvent).not.toHaveBeenCalled();
  });
});
