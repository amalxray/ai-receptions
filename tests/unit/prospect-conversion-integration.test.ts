import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  lead: null as Record<string, unknown> | null,
  linkedClinicId: null as string | null,
  events: [] as Array<Record<string, unknown>>,
  clinicInserts: [] as Array<Record<string, unknown>>,
  subscriptionInserts: [] as Array<Record<string, unknown>>,
}));

const mocks = vi.hoisted(() => ({
  createPublicLead: vi.fn(),
  findUniqueProspectMatch: vi.fn(),
  linkProspectToClinic: vi.fn(),
  recordGrowthAcquisitionEvent: vi.fn(),
  recordGrowthMilestoneEvent: vi.fn(),
  createUser: vi.fn(),
  addClinicSubdomain: vi.fn(),
  persistClinicProvisioning: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/config', () => ({
  getSupabaseEnvConfig: () => ({ isConfigured: true }),
}));
vi.mock('@/lib/demoState', () => ({
  demoFallbackAllowed: () => false,
}));
vi.mock('@/lib/services/permissionGate', () => ({
  permissionDenied: vi.fn(async () => null),
}));
vi.mock('@/lib/services/leads', () => ({
  getLeads: vi.fn(),
  createLead: vi.fn(),
  createPublicLead: mocks.createPublicLead,
}));
vi.mock('@/lib/services/prospectIdentity', () => ({
  findUniqueProspectMatch: mocks.findUniqueProspectMatch,
  linkProspectToClinic: mocks.linkProspectToClinic,
}));
vi.mock('@/lib/analytics/growthAcquisitionEvents', () => ({
  recordGrowthAcquisitionEvent: mocks.recordGrowthAcquisitionEvent,
}));
vi.mock('@/lib/analytics/growthMilestoneEvents', () => ({
  recordGrowthMilestoneEvent: mocks.recordGrowthMilestoneEvent,
}));
vi.mock('@/lib/vercel/domains', () => ({
  addClinicSubdomain: mocks.addClinicSubdomain,
}));
vi.mock('@/lib/services/clinicProvisioning', () => ({
  persistClinicProvisioning: mocks.persistClinicProvisioning,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: mocks.from,
    auth: {
      admin: {
        createUser: mocks.createUser,
        deleteUser: vi.fn(),
      },
    },
  },
}));

import { POST as postLead } from '@/app/api/leads/route';
import { POST as postRegister } from '@/app/api/auth/register/route';

beforeEach(() => {
  vi.clearAllMocks();
  state.lead = null;
  state.linkedClinicId = null;
  state.events = [];
  state.clinicInserts = [];
  state.subscriptionInserts = [];

  mocks.createPublicLead.mockImplementation(async (input: Record<string, unknown>) => {
    state.lead = {
      id: 'lead-1',
      name: input.name,
      email: input.email,
      phone: input.phone,
      source: input.source,
      status: 'new',
      metadata: input.metadata,
      marketing_attribution: input.marketing_attribution,
    };
    return state.lead;
  });
  mocks.findUniqueProspectMatch.mockResolvedValue({
    method: 'email',
    prospect: {
      id: 'prospect-1',
      clinic_name: 'عيادة النور',
      email: 'owner@example.test',
      phone: '+970590000000',
      city: 'نابلس',
      country: 'PS',
      status: 'new',
      metadata: {},
    },
  });
  mocks.linkProspectToClinic.mockImplementation(async (input: Record<string, unknown>) => {
    state.linkedClinicId = input.clinicId as string;
    return { linked: true, alreadyLinked: false };
  });
  mocks.recordGrowthAcquisitionEvent.mockImplementation(async (input: Record<string, unknown>) => {
    state.events.push(input);
    return true;
  });
  mocks.createUser.mockResolvedValue({
    data: { user: { id: 'user-1' } },
    error: null,
  });
  mocks.addClinicSubdomain.mockResolvedValue({
    success: true,
    domain: 'clinic.dentairec.com',
    alreadyExisted: false,
  });
  mocks.persistClinicProvisioning.mockResolvedValue(undefined);
  mocks.from.mockImplementation((table: string) => {
    const chain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'is', 'insert', 'update', 'limit']) {
      chain[method] = vi.fn((payload?: unknown) => {
        if (method === 'insert' && payload) {
          if (table === 'clinics') state.clinicInserts.push(payload as Record<string, unknown>);
          if (table === 'subscriptions') state.subscriptionInserts.push(payload as Record<string, unknown>);
        }
        return chain;
      });
    }
    chain.maybeSingle = vi.fn(async () => ({ data: null, error: null }));
    chain.limit = vi.fn(async () => ({ data: [], error: null }));
    chain.single = vi.fn(async () => ({
      data: table === 'clinics'
        ? { id: 'clinic-1', name: 'عيادة النور', slug: 'clinic' }
        : null,
      error: null,
    }));
    chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(table === 'clinics'
        ? { count: 0, error: null }
        : { error: null }).then(resolve, reject);
    return chain;
  });
});

describe('Lead to Prospect to registration integration', () => {
  it('preserves attribution and links the same prospect through clinic and trial', async () => {
    const leadResponse = await postLead(new NextRequest('https://app.test/api/leads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'عيادة النور',
        email: 'owner@example.test',
        phone: '+970590000000',
        source: 'landing_page_contact',
        request_id: 'request-123456',
        metadata: {
          market_country: 'PS',
          market_city: 'نابلس',
          need: 'ai_reception',
          attribution: {
            source: 'buyer_intent',
            utm_source: 'google',
            utm_campaign: 'clinic-growth',
            utm_content: 'after-hours-reception',
          },
        },
      }),
    }));

    expect(leadResponse.status).toBe(201);
    expect(state.lead).toMatchObject({
      metadata: {
        prospect_id: 'prospect-1',
        prospect_match_method: 'email',
        attribution: {
          source: 'buyer_intent',
          utm_source: 'google',
          utm_campaign: 'clinic-growth',
          utm_content: 'after-hours-reception',
        },
      },
      marketing_attribution: {
        source: 'buyer_intent',
        utm_source: 'google',
        utm_campaign: 'clinic-growth',
        utm_content: 'after-hours-reception',
      },
    });

    const registerResponse = await postRegister(new Request('https://app.test/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@example.test',
        password: 'test-password',
        clinic_name: 'عيادة النور',
        clinic_slug: 'clinic',
        phone: '+970590000000',
        attribution: {
          source: 'buyer_intent',
          utm_source: 'google',
          utm_campaign: 'clinic-growth',
          utm_content: 'after-hours-reception',
        },
      }),
    }));

    expect(registerResponse.status).toBe(201);
    expect(state.linkedClinicId).toBe('clinic-1');
    expect(state.clinicInserts).toHaveLength(1);
    expect(state.subscriptionInserts).toHaveLength(1);
    expect(state.subscriptionInserts[0]).toMatchObject({
      clinic_id: 'clinic-1',
      plan_id: 'free_trial',
      status: 'trialing',
      billing_status: 'trial',
    });

    const eventTypes = state.events.map((event) => event.type);
    expect(eventTypes).toEqual([
      'lead_request',
      'registration_started',
      'registration_completed',
      'trial_started',
    ]);
    for (const event of state.events.filter((event) =>
      event.type === 'registration_started'
      || event.type === 'registration_completed'
      || event.type === 'trial_started'
    )) {
      expect(event).toMatchObject({
        prospectId: 'prospect-1',
        source: 'buyer_intent',
        utmSource: 'google',
        utmCampaign: 'clinic-growth',
        utmContent: 'after-hours-reception',
      });
    }
  });
});
