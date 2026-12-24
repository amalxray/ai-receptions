import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockPermission = vi.hoisted(() => ({ permissionDenied: vi.fn() }));
vi.mock('@/lib/services/permissionGate', () => ({
  permissionDenied: mockPermission.permissionDenied,
}));

const mockLeads = vi.hoisted(() => ({
  getLeads: vi.fn(),
  createLead: vi.fn(),
  createPublicLead: vi.fn(),
}));
vi.mock('@/lib/services/leads', () => mockLeads);

vi.mock('@/lib/config', () => ({
  getSupabaseEnvConfig: () => ({ isConfigured: true }),
}));
vi.mock('@/lib/demoState', () => ({
  demoFallbackAllowed: () => false,
}));

const mockProspectIdentity = vi.hoisted(() => ({ findUniqueProspectMatch: vi.fn() }));
vi.mock('@/lib/services/prospectIdentity', () => mockProspectIdentity);

const mockAcquisition = vi.hoisted(() => ({ recordGrowthAcquisitionEvent: vi.fn() }));
vi.mock('@/lib/analytics/growthAcquisitionEvents', () => mockAcquisition);

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    }),
  },
}));

import { GET, POST } from '@/app/api/leads/route';

describe('lead API permission gates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProspectIdentity.findUniqueProspectMatch.mockResolvedValue(null);
  });

  it('requires view_leads before listing clinic leads', async () => {
    mockPermission.permissionDenied.mockResolvedValueOnce(new Response(null, { status: 403 }));

    const response = await GET(new NextRequest('https://app.test/api/leads?clinic_id=clinic-1'));

    expect(response.status).toBe(403);
    expect(mockPermission.permissionDenied).toHaveBeenCalledWith(
      expect.any(Request),
      'clinic-1',
      'view_leads',
    );
    expect(mockLeads.getLeads).not.toHaveBeenCalled();
  });

  it('requires manage_leads before creating a clinic lead', async () => {
    mockPermission.permissionDenied.mockResolvedValueOnce(new Response(null, { status: 403 }));

    const response = await POST(new NextRequest('https://app.test/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clinic_id: '11111111-1111-1111-1111-111111111111',
        name: 'Lead',
        email: '',
        phone: '0500000000',
        source: 'dashboard',
        status: 'new',
      }),
    }));

    expect(response.status).toBe(403);
    expect(mockPermission.permissionDenied).toHaveBeenCalledWith(
      expect.any(Request),
      '11111111-1111-1111-1111-111111111111',
      'manage_leads',
    );
    expect(mockLeads.createLead).not.toHaveBeenCalled();
  });

  it('stores validated market and campaign details for public leads', async () => {
    mockLeads.createPublicLead.mockResolvedValueOnce({
      id: 'lead-1',
      name: 'عيادة النور',
      email: 'clinic@example.com',
      phone: '+970590000000',
      source: 'landing_page_contact',
      status: 'new',
    });

    const response = await POST(new NextRequest('https://app.test/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'عيادة النور',
        email: 'clinic@example.com',
        phone: '+970590000000',
        source: 'landing_page_contact',
        metadata: {
          market_country: 'PS',
          market_city: 'رام الله',
          need: 'ai_reception',
          attribution: {
            utm_source: 'google',
            utm_campaign: 'clinic-growth',
            email: 'should-not-be-stored',
          },
        },
      }),
    }));

    expect(response.status).toBe(201);
    expect(mockLeads.createPublicLead).toHaveBeenCalledWith({
      name: 'عيادة النور',
      email: 'clinic@example.com',
      phone: '+970590000000',
      source: 'landing_page_contact',
      metadata: {
        market_country: 'PS',
        market_city: 'رام الله',
        need: 'ai_reception',
        attribution: { utm_source: 'google', utm_campaign: 'clinic-growth' },
      },
      marketing_attribution: { utm_source: 'google', utm_campaign: 'clinic-growth' },
    });
  });

  it('accepts a legacy public-form source and stores it as a generic contact lead', async () => {
    mockLeads.createPublicLead.mockResolvedValueOnce({
      id: 'lead-2',
      name: 'Clinic Owner',
      email: '',
      phone: '+970590000001',
      source: 'landing_page_contact',
      status: 'new',
    });

    const response = await POST(new NextRequest('https://app.test/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Clinic Owner',
        phone: '+970590000001',
        source: 'landing_page_founding_offer',
        metadata: { market_city: '', attribution: {} },
      }),
    }));

    expect(response.status).toBe(201);
    expect(mockLeads.createPublicLead).toHaveBeenCalledWith({
      name: 'Clinic Owner',
      email: '',
      phone: '+970590000001',
      source: 'landing_page_contact',
      metadata: {
        market_city: '',
        attribution: {},
      },
      marketing_attribution: {},
    });
  });
});
