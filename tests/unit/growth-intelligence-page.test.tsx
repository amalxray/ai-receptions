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
    const text = collectText(page.props.children).replace(/\s+/g, ' ');

    expect(mocks.from).toHaveBeenCalledWith('growth_search_opportunities');
    expect(text).toContain('Growth Intelligence');
    expect(text).toContain(
      '\u0630\u0643\u0627\u0621 \u0627\u0644\u0646\u0645\u0648 \u0648\u0627\u0644\u0627\u0643\u062a\u0633\u0627\u0628',
    );
    expect(text).toContain(
      '\u0628\u064a\u0627\u0646\u0627\u062a \u0642\u064f\u064a\u0633\u062a \u0641\u0639\u0644\u064a\u0627\u064b',
    );
    expect(text).toContain(
      '\u0628\u064a\u0627\u0646\u0627\u062a \u0645\u0646 \u0645\u0635\u062f\u0631 \u062e\u0627\u0631\u062c\u064a',
    );
    expect(text).toContain(
      '\u0644\u0645 \u064a\u062a\u0645 \u0627\u0644\u062a\u062d\u0642\u0642 \u0628\u0639\u062f',
    );
    expect(text).toContain('\u0641\u0631\u0635 \u0646\u064a\u0629 \u0627\u0644\u0634\u0631\u0627\u0621');
    expect(text).toContain(
      '\u0638\u0647\u0648\u0631 \u0627\u0644\u0645\u0646\u0635\u0627\u062a \u0627\u0644\u0630\u0643\u064a\u0629',
    );
    expect(text).toContain('\u0645\u0633\u0627\u0631 \u0627\u0644\u062a\u062d\u0648\u064a\u0644');
    expect(text).toContain('\u0639\u0627\u0644\u064a\u0629 \u00b7 \u0645\u0648\u062b\u0651\u0642');
    expect(text).toContain('buyer-intent-query-1');
    expect(text).toContain('buyer-intent-query-20');
  });
});
