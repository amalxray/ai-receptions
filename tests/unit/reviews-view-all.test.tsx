import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import ReviewsSection from '@/components/public/ReviewsSection';
import type { ReviewStats } from '@/lib/services/reviewsService';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { clinicName?: string; count?: number; rating?: number }) => {
    const messages: Record<string, string> = {
      reviewsOfClinic: `آراء مراجعي ${values?.clinicName ?? ''}`,
      reviewCount: `${values?.count ?? 0} تقييم`,
      reviewCountAria: `${values?.count ?? 0} تقييم`,
      starRatingAria: `${values?.rating ?? 0} من 5 نجوم`,
      ratingDistribution: 'توزيع التقييمات',
      ratingDistributionAria: 'توزيع التقييمات من 1 إلى 5',
      viewAllReviews: `عرض كل التقييمات (${values?.count ?? 0})`,
    };
    return messages[key] ?? key;
  },
}));

const stats6: ReviewStats = { total: 6, average: 4.5, distribution: { 1: 0, 2: 0, 3: 1, 4: 1, 5: 4 } };
const stats3: ReviewStats = { total: 3, average: 4.0, distribution: { 1: 0, 2: 0, 3: 1, 4: 1, 5: 1 } };

describe('ReviewsSection view-all link (Phase 3b)', () => {
  it('أ) shows "عرض كل التقييمات" when total > 5 and href given', () => {
    const html = renderToStaticMarkup(
      <ReviewsSection clinicName="عيادة" stats={stats6} items={[]} viewAllHref="/amal/reviews" />
    );
    expect(html).toContain('عرض كل التقييمات (6)');
    expect(html).toContain('href="/amal/reviews"');
  });

  it('ب) hides the link when total <= 5', () => {
    const html = renderToStaticMarkup(
      <ReviewsSection clinicName="عيادة" stats={stats3} items={[]} viewAllHref="/amal/reviews" />
    );
    expect(html).not.toContain('عرض كل التقييمات');
  });

  it('ج) hides the link on the full page (hideViewAll)', () => {
    const html = renderToStaticMarkup(
      <ReviewsSection clinicName="عيادة" stats={stats6} items={[]} viewAllHref="/amal/reviews" hideViewAll />
    );
    expect(html).not.toContain('عرض كل التقييمات');
  });

  it('د) no link without href (backward compatible — existing callers)', () => {
    const html = renderToStaticMarkup(<ReviewsSection clinicName="عيادة" stats={stats6} items={[]} />);
    expect(html).not.toContain('عرض كل التقييمات');
  });

  it('uses the clinic name in the heading, not the platform name', () => {
    const html = renderToStaticMarkup(
      <ReviewsSection clinicName="عيادة الرياض" stats={stats3} items={[]} />
    );
    expect(html).toContain('آراء مراجعي عيادة الرياض');
    expect(html).not.toContain('مركز أمل');
  });
});
