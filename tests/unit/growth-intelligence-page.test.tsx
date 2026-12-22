import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  from: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: mocks.requirePlatformAdmin,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: mocks.from },
}));

import GrowthIntelligencePage from '@/app/admin/growth-intelligence/page';

function collectText(node: React.ReactNode): string {
  return React.Children.toArray(node)
    .map((child) => {
      if (typeof child === 'string' || typeof child === 'number') return String(child);
      if (React.isValidElement<{ children?: React.ReactNode }>(child)) {
        return collectText(child.props.children);
      }
      return '';
    })
    .join(' ');
}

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
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('renders the queried opportunities for an authorized owner', async () => {
    mocks.requirePlatformAdmin.mockResolvedValue({
      ok: true,
      admin: { role: 'owner' },
    });
    const opportunities = Array.from({ length: 20 }, (_, index) => ({
      id: `opportunity-${index + 1}`,
      country: 'SA',
      language: 'ar' as const,
      audience_type: 'clinic_owner',
      query: `buyer-intent-query-${index + 1}`,
      intent: 'شراء أو تجربة نظام استقبال',
      purchase_intent_score: 90,
      platform: 'google',
      source_url: null,
      competitors: [],
      dentairec_page: '/solutions',
      visibility_gap: null,
      conversion_action: 'طلب عرض',
      confidence: 'high' as const,
      evidence_status: 'verified' as const,
      evidence_summary: null,
      discovered_at: '2026-12-22T00:00:00.000Z',
      last_verified_at: null,
    }));
    const result = { data: opportunities, error: null };
    const queryBuilder = {
      select: vi.fn(() => queryBuilder),
      order: vi.fn(() => queryBuilder),
      limit: vi.fn(() => queryBuilder),
      eq: vi.fn(() => queryBuilder),
      then: (
        resolve: (value: typeof result) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => Promise.resolve(result).then(resolve, reject),
    };
    mocks.from.mockReturnValue(queryBuilder);

    const page = await GrowthIntelligencePage({});
    const text = collectText(page.props.children);

    expect(mocks.from).toHaveBeenCalledWith('growth_search_opportunities');
    expect(text).toContain('Growth Intelligence');
    expect(text).toContain('buyer-intent-query-1');
    expect(text).toContain('buyer-intent-query-20');
  });
});
