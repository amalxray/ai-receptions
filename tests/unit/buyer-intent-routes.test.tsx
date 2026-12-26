import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/analytics/marketingEvents', () => ({
  trackMarketingEvent: vi.fn(),
}));

import BuyerIntentSolutionsPage from '@/app/solutions/page';
import BuyerIntentSolutionPage, {
  generateMetadata,
  generateStaticParams,
} from '@/app/solutions/[slug]/page';
import {
  BUYER_INTENT_SOLUTIONS,
  buyerIntentHref,
} from '@/lib/marketing/buyerIntentSolutions';

describe('buyer-intent solution routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exposes a static route for every mapped Growth Intelligence target', () => {
    expect(generateStaticParams()).toEqual([
      { slug: 'after-hours-reception' },
      { slug: 'dental-appointment-booking' },
    ]);
    expect(BUYER_INTENT_SOLUTIONS).toHaveLength(2);
  });

  it('renders both commercial pages with working registration and demo-request CTAs', () => {
    vi.stubGlobal('React', React);

    for (const solution of BUYER_INTENT_SOLUTIONS) {
      const markup = renderToStaticMarkup(
        BuyerIntentSolutionPage({ params: { slug: solution.slug } }),
      );

      expect(markup).toContain(solution.title);
      expect(markup).toContain('ابدأ التجربة المجانية');
      expect(markup).toContain('اطلب عرضاً توضيحياً');
      expect(markup).toContain('href="/pricing"');
      expect(markup).toContain(
        `href="/register?source=buyer_intent&amp;utm_content=${solution.slug}"`,
      );
      expect(markup).toContain(
        `href="/?source=buyer_intent&amp;utm_content=${solution.slug}#founding"`,
      );
      expect(markup).toContain('application/ld+json');
    }
  });

  it('renders the solutions index and uses canonical metadata for direct routes', async () => {
    vi.stubGlobal('React', React);

    const indexMarkup = renderToStaticMarkup(BuyerIntentSolutionsPage());
    expect(indexMarkup).toContain('/solutions/after-hours-reception');
    expect(indexMarkup).toContain('/solutions/dental-appointment-booking');
    expect(indexMarkup).toContain('/demo?source=buyer_intent');
    expect(indexMarkup).toContain('href="/pricing"');

    for (const { slug } of generateStaticParams()) {
      const metadata = await generateMetadata({ params: { slug } });
      expect(metadata.alternates?.canonical).toContain(`/solutions/${slug}`);
      expect(metadata.title).toContain('Dentairec');
    }
  });

  it('preserves the intended campaign links for registration and lead requests', () => {
    expect(buyerIntentHref('after-hours-reception', 'register')).toBe(
      '/register?source=buyer_intent&utm_content=after-hours-reception',
    );
    expect(buyerIntentHref('dental-appointment-booking', 'lead')).toBe(
      '/?source=buyer_intent&utm_content=dental-appointment-booking#founding',
    );
  });
});
