import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('React', React);
    mocks.redirect.mockImplementation((destination: string) => {
      throw new Error(`NEXT_REDIRECT:${destination}`);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('redirects sessions without platform-admin access', async () => {
    mocks.requirePlatformAdmin.mockResolvedValue({ ok: false, status: 401 });

    await expect(GrowthIntelligencePage({})).rejects.toThrow(
      'NEXT_REDIRECT:/login?next=/admin/growth-intelligence',
    );
    expect(mocks.fetch).not.toHaveBeenCalled();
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
});
