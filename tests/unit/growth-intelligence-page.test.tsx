import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  redirect: vi.fn(),
  getCookie: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: mocks.requirePlatformAdmin,
}));
vi.mock('next/navigation', () => ({
  redirect: mocks.redirect,
}));
vi.mock('next/headers', () => ({
  headers: () => ({ get: mocks.getCookie }),
}));
vi.mock('@/lib/communications/links', () => ({
  getAppBaseUrl: () => 'https://www.dentairec.com',
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: undefined,
}));

import GrowthIntelligencePage from '@/app/admin/growth-intelligence/page';

describe('Growth Intelligence page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('loads opportunities through the authenticated API without a direct Supabase client', async () => {
    mocks.requirePlatformAdmin.mockResolvedValue({ ok: true });
    mocks.getCookie.mockReturnValue('sb-auth-token=test');
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          opportunities: [
            {
              id: 'opportunity-1',
              country: 'SA',
              language: 'ar',
              audience_type: 'clinic_owner',
              query: 'نظام حجز عيادة أسنان',
              intent: 'بحث تجاري',
              purchase_intent_score: 91,
              platform: 'google',
              source_url: null,
              competitors: [],
              dentairec_page: '/solutions/dental-appointment-booking',
              visibility_gap: null,
              conversion_action: 'عرض الحل',
              confidence: 'high',
              evidence_status: 'verified',
              evidence_summary: null,
              discovered_at: '2026-12-23T00:00:00Z',
              last_verified_at: null,
            },
          ],
        },
      }),
    });
    vi.stubGlobal('fetch', mocks.fetch);
    vi.stubGlobal('React', React);

    const page = await GrowthIntelligencePage({ searchParams: { country: 'SA' } });
    const markup = renderToStaticMarkup(page);

    expect(mocks.fetch).toHaveBeenCalledWith(
      'https://www.dentairec.com/api/admin/growth-intelligence',
      expect.objectContaining({
        cache: 'no-store',
        headers: { cookie: 'sb-auth-token=test' },
      }),
    );
    expect(markup).toContain('نظام حجز عيادة أسنان');
    expect(markup).toContain('عرض الحل');
  });
  it('renders event-backed counts and historical coverage as unknown', async () => {
    mocks.requirePlatformAdmin.mockResolvedValue({ ok: true });
    mocks.getCookie.mockReturnValue('sb-auth-token=test');
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          opportunities: [],
          activation_retention: {
            definition: { returnedAfterDays: 7, inactiveAfterDays: 30, returnEligible: 0, inactiveEligible: 0 },
            institutionSegments: {
              totalInstitutions: 4,
              operationalInstitutions: 1,
              trialInstitutions: 3,
              payingCustomers: 1,
              awaitingPayment: 0,
              paymentUnverified: 1,
              trialToPaidConversions: 0,
              trialToPaidCohortSize: 0,
              trialToPaidConversionRate: null,
              trialHistoryCoverage: 'missing',
              payingCustomersWithoutRecordedTrialHistory: 1,
            },
            stages: [
              { key: 'clinic_registered', count: 2, rate: 100, notObserved: 0, conversionFromPrevious: null, notObservedFromPrevious: null },
              { key: 'ai_reception_enabled', count: 1, rate: 50, notObserved: 1, conversionFromPrevious: 50, notObservedFromPrevious: 1 },
            ],
            milestoneHistory: {
              totalClinicRecords: 4,
              registrationsWithEvent: 2,
              clinicsWithoutRegistrationEvent: 2,
              milestoneClinicsWithoutRegistrationEvent: 0,
            },
            retention: { returned: 0, returnedRate: 0, inactive: 0, inactiveRate: 0 },
            acquisitionSources: [],
          },
          prospect_acquisition_path: {
            registrations: 0,
            trials: 0,
            paid_subscriptions: 0,
            event_history_coverage: 'missing',
          },
        },
      }),
    });
    vi.stubGlobal('fetch', mocks.fetch);
    vi.stubGlobal('React', React);

    const page = await GrowthIntelligencePage({});
    const markup = renderToStaticMarkup(page);

    expect(markup).toContain('AI reception enabled event');
    expect(markup).toContain('Operational institutions');
    expect(markup).toContain('Trial institutions');
    expect(markup).toContain('Paying customers');
    expect(markup).toContain('Trial → paid conversion');
    expect(markup).toContain('Not available');
    expect(markup).toContain('Not counted as paying:');
    expect(markup).toContain('Historical coverage is missing for 2 clinics; their stage status is unknown.');
    expect(markup).toContain('Ordered transition recorded: 50%');
    expect(markup).toContain('Event not recorded: 1');
    expect(markup).toContain('مسار الاكتساب المرتبط بـProspects');
    expect(markup).toContain('بيانات الربط التاريخية غير متاحة');
  });
});
