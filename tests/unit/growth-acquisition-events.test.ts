import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  upsert: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: mocks.from },
}));
vi.mock('@/lib/server/logging', () => ({
  logEvent: mocks.logEvent,
}));

import { recordGrowthAcquisitionEvent } from '@/lib/analytics/growthAcquisitionEvents';

function prospectQuery(data: Record<string, unknown>) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
  };
}

describe('growth acquisition event filtering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.upsert.mockResolvedValue({ error: null });
  });

  it('does not write commercial acquisition events for the Amal prospect', async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === 'prospects') {
        return prospectQuery({
          clinic_name: 'مركز أمل لتصوير الأسنان والفكين',
          website: 'https://amal-x-ray-center.dentairec.com',
        });
      }
      return { upsert: mocks.upsert };
    });

    await expect(recordGrowthAcquisitionEvent({
      type: 'commercial_visit',
      sourceKey: 'prospect_created:amal',
      prospectId: 'amal',
    })).resolves.toBe(true);

    expect(mocks.from).toHaveBeenCalledWith('prospects');
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('writes acquisition events for other prospects', async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === 'prospects') {
        return prospectQuery({
          clinic_name: 'عيادة أخرى',
          website: 'https://other.example.com',
        });
      }
      return { upsert: mocks.upsert };
    });

    await expect(recordGrowthAcquisitionEvent({
      type: 'lead_request',
      sourceKey: 'lead_request:lead-1',
      prospectId: 'prospect-1',
    })).resolves.toBe(true);

    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      source_key: 'lead_request:lead-1',
      prospect_id: 'prospect-1',
      event_type: 'lead_request',
    }), expect.objectContaining({ onConflict: 'source_key' }));
  });
});
