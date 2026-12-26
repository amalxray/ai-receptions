import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  createUser: vi.fn(),
  recordGrowthAcquisitionEvent: vi.fn(),
  recordGrowthMilestoneEvent: vi.fn(),
  addClinicSubdomain: vi.fn(),
  persistClinicProvisioning: vi.fn(),
  findUniqueProspectMatch: vi.fn(),
  linkProspectToClinic: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: mocks.from,
    auth: { admin: { createUser: mocks.createUser, deleteUser: vi.fn() } },
  },
}));
vi.mock('@/lib/analytics/growthAcquisitionEvents', () => ({
  recordGrowthAcquisitionEvent: mocks.recordGrowthAcquisitionEvent,
}));
vi.mock('@/lib/analytics/growthMilestoneEvents', () => ({
  recordGrowthMilestoneEvent: mocks.recordGrowthMilestoneEvent,
}));
vi.mock('@/lib/vercel/domains', () => ({ addClinicSubdomain: mocks.addClinicSubdomain }));
vi.mock('@/lib/services/clinicProvisioning', () => ({ persistClinicProvisioning: mocks.persistClinicProvisioning }));
vi.mock('@/lib/services/prospectIdentity', () => ({
  findUniqueProspectMatch: mocks.findUniqueProspectMatch,
  linkProspectToClinic: mocks.linkProspectToClinic,
}));

import { POST } from '@/app/api/auth/register/route';

const RECENT_SESSION_ID = String(Math.floor(Date.now() / 1000) - 60);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUniqueProspectMatch.mockResolvedValue(null);
  mocks.linkProspectToClinic.mockResolvedValue({ linked: false, alreadyLinked: false });
  mocks.createUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
  mocks.addClinicSubdomain.mockResolvedValue({ success: true, domain: 'test.dentairec.com', alreadyExisted: false });
  mocks.persistClinicProvisioning.mockResolvedValue(undefined);
  mocks.from.mockImplementation((table: string) => {
    const chain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'is', 'insert']) chain[method] = vi.fn(() => chain);
    chain.maybeSingle = vi.fn(async () => ({ data: null, error: null }));
    chain.single = vi.fn(async () => ({ data: { id: 'clinic-1', name: 'Clinic', slug: 'clinic' }, error: null }));
    chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(table === 'clinics' ? { count: 0, error: null } : { error: null }).then(resolve, reject);
    return chain;
  });
});

describe('clinic registration growth milestone', () => {
  it('records clinic_registered after clinic, trial, and owner membership are created', async () => {
    const response = await POST(new Request('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@example.test',
        password: 'test-password',
        clinic_name: 'Clinic',
        clinic_slug: 'clinic',
        country: 'PS',
        analytics_consent: true,
        ga_client_id: '123456789.987654321',
        ga_session_id: RECENT_SESSION_ID,
        attribution: { utm_source: 'google', utm_campaign: 'launch' },
      }),
    }));

    expect(response.status).toBe(201);
    expect(mocks.recordGrowthMilestoneEvent).toHaveBeenCalledWith(expect.objectContaining({
      clinicId: 'clinic-1',
      eventType: 'clinic_registered',
      attribution: expect.objectContaining({ utmSource: 'google', utmCampaign: 'launch' }),
    }));
    expect(mocks.recordGrowthAcquisitionEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'registration_started',
      sessionId: RECENT_SESSION_ID,
      metadata: expect.objectContaining({ ga_client_id: '123456789.987654321' }),
    }));
    expect(mocks.recordGrowthAcquisitionEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'registration_completed',
      sessionId: RECENT_SESSION_ID,
      metadata: { ga_client_id: '123456789.987654321' },
    }));
  });

  it('does not associate a session ID when analytics consent was not granted', async () => {
    const response = await POST(new Request('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@example.test',
        password: 'test-password',
        clinic_name: 'Clinic',
        clinic_slug: 'clinic',
        country: 'PS',
        analytics_consent: false,
        ga_client_id: '123456789.987654321',
        ga_session_id: RECENT_SESSION_ID,
      }),
    }));

    expect(response.status).toBe(201);
    const events = mocks.recordGrowthAcquisitionEvent.mock.calls.map(([event]) => event);
    expect(events).toHaveLength(2);
    expect(events.every((event) => event.sessionId === undefined)).toBe(true);
    expect(events.every((event) => !event.metadata?.ga_client_id)).toBe(true);
  });
});
