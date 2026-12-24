import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  recordGrowthAcquisitionEvent: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: mocks.from },
}));
vi.mock('@/lib/analytics/growthAcquisitionEvents', () => ({
  recordGrowthAcquisitionEvent: mocks.recordGrowthAcquisitionEvent,
}));
vi.mock('@/lib/server/logging', () => ({
  logEvent: mocks.logEvent,
}));

import {
  findUniqueProspectMatch,
  normalizeProspectEmail,
  normalizeProspectPhone,
  linkProspectToClinic,
} from '@/lib/services/prospectIdentity';

function prospectQuery(rows: Array<Record<string, unknown>>) {
  return {
    select: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: rows, error: null }),
  };
}

describe('prospect identity matching', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.recordGrowthAcquisitionEvent.mockResolvedValue(true);
  });

  it('normalizes email and Palestinian phone values', () => {
    expect(normalizeProspectEmail('  Clinic@Example.COM ')).toBe('clinic@example.com');
    expect(normalizeProspectPhone('0599-123-456')).toBe('970599123456');
    expect(normalizeProspectPhone('+972 599 123 456')).toBe('970599123456');
  });

  it('matches one prospect by email', async () => {
    mocks.from.mockReturnValue(prospectQuery([
      { id: 'p1', clinic_name: 'عيادة النور', email: 'clinic@example.com', phone: null, city: 'نابلس', country: 'PS', status: 'new', metadata: {} },
    ]));
    await expect(findUniqueProspectMatch({ email: 'Clinic@Example.com' })).resolves.toMatchObject({
      method: 'email',
      prospect: { id: 'p1' },
    });
  });

  it('does not match by name and city alone', async () => {
    mocks.from.mockReturnValue(prospectQuery([
      { id: 'p1', clinic_name: 'عيادة النور', email: null, phone: null, city: 'نابلس', country: 'PS', status: 'new', metadata: {} },
    ]));
    await expect(findUniqueProspectMatch({})).resolves.toBeNull();
  });

  it('does not link when email and phone identify different prospects', async () => {
    mocks.from.mockReturnValue(prospectQuery([
      { id: 'p1', clinic_name: 'A', email: 'clinic@example.com', phone: '0599111111', city: 'نابلس', country: 'PS', status: 'new', metadata: {} },
      { id: 'p2', clinic_name: 'B', email: 'other@example.com', phone: '0599222222', city: 'نابلس', country: 'PS', status: 'new', metadata: {} },
    ]));
    await expect(findUniqueProspectMatch({
      email: 'clinic@example.com',
      phone: '0599222222',
    })).resolves.toBeNull();
  });

  it('links a unique prospect and records an idempotent lifecycle event', async () => {
    const prospectUpdate = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    const clinicLookup = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { id: 'c1', settings: { growth_attribution: { source: 'buyer_intent' } } },
        error: null,
      }),
    };
    const clinicUpdate = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    mocks.from.mockImplementation((table: string) => {
      if (table === 'prospects') return prospectUpdate;
      if (table === 'clinics') return clinicLookup;
      return clinicUpdate;
    });

    await expect(linkProspectToClinic({
      prospect: { id: 'p1', clinic_name: 'A', email: 'clinic@example.com', phone: null, city: 'نابلس', country: 'PS', status: 'new', metadata: {} },
      method: 'email',
      clinicId: 'c1',
      source: 'buyer_intent',
    })).resolves.toEqual({ linked: true, alreadyLinked: false });

    expect(mocks.recordGrowthAcquisitionEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'commercial_visit',
      sourceKey: 'prospect_converted:p1:c1',
      prospectId: 'p1',
      metadata: expect.objectContaining({ stage: 'prospect_converted', clinic_id: 'c1' }),
    }));
  });

  it('keeps Amal out of Dentairec commercial acquisition events', async () => {
    const prospectLookup = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          clinic_name: 'مركز أمل لتصوير الأسنان والفكين',
          website: 'https://amal-x-ray-center.dentairec.com',
        },
        error: null,
      }),
    };
    mocks.from.mockReturnValue(prospectLookup);

    const actual = await vi.importActual<typeof import('@/lib/analytics/growthAcquisitionEvents')>(
      '@/lib/analytics/growthAcquisitionEvents',
    );
    await expect(actual.recordGrowthAcquisitionEvent({
      type: 'commercial_visit',
      sourceKey: 'prospect_created:p-amal',
      prospectId: 'p-amal',
    })).resolves.toBe(true);

    expect(mocks.from).toHaveBeenCalledWith('prospects');
    expect(mocks.from).not.toHaveBeenCalledWith('growth_acquisition_events');
  });
});
