import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

import { recordGrowthMilestoneEvent } from '@/lib/analytics/growthMilestoneEvents';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.from.mockReturnValue({ upsert: mocks.upsert });
  mocks.upsert.mockResolvedValue({ error: null });
});

describe('growth milestone events', () => {
  it('uses a stable primary key and ignore-duplicate upsert for retry-safe writes', async () => {
    const input = {
      clinicId: '11111111-1111-4111-8111-111111111111',
      eventType: 'first_booking_created' as const,
      attribution: { source: 'website', utmSource: 'google', utmCampaign: 'winter' },
    };

    await expect(recordGrowthMilestoneEvent(input)).resolves.toBe(true);
    await expect(recordGrowthMilestoneEvent(input)).resolves.toBe(true);

    expect(mocks.from).toHaveBeenCalledWith('ai_events');
    expect(mocks.upsert).toHaveBeenCalledTimes(2);
    const first = mocks.upsert.mock.calls[0];
    const second = mocks.upsert.mock.calls[1];
    expect(first[0]).toMatchObject({
      clinic_id: input.clinicId,
      event_type: input.eventType,
      payload: { source: 'website', utm_source: 'google', utm_campaign: 'winter' },
    });
    expect(first[0].id).toBe(second[0].id);
    expect(first[1]).toEqual({ onConflict: 'id', ignoreDuplicates: true });
    expect(JSON.stringify(first[0].payload)).not.toMatch(/patient|phone|email|name/i);
  });

  it('reads source and UTM from the clinic registration acquisition row when not passed', async () => {
    const attributionQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { source: 'website', utm_source: 'google', utm_campaign: 'winter', utm_content: null },
        error: null,
      }),
    };
    mocks.from.mockImplementation((table: string) => table === 'growth_acquisition_events'
      ? attributionQuery
      : { upsert: mocks.upsert });

    await recordGrowthMilestoneEvent({
      clinicId: '11111111-1111-4111-8111-111111111111',
      eventType: 'clinic_setup_completed',
    });

    expect(attributionQuery.eq).toHaveBeenCalledWith(
      'source_key',
      'registration_completed:11111111-1111-4111-8111-111111111111',
    );
    expect(mocks.upsert.mock.calls[0][0].payload).toEqual({
      source: 'website', utm_source: 'google', utm_campaign: 'winter',
    });
  });
});
