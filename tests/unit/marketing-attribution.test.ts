import { describe, expect, it } from 'vitest';
import {
  attributionFromSearch,
  isPublicPlanId,
  resolveMarketingAttribution,
  sanitizeMarketingAttribution,
  withMarketingAttribution,
} from '@/lib/analytics/marketingAttribution';
import { isCommercialIntentArticle } from '@/lib/seo/commercialIntent';

describe('marketing attribution and plan handoff', () => {
  it('keeps only bounded campaign attribution and never carries unknown query values', () => {
    expect(sanitizeMarketingAttribution({
      utm_source: 'google',
      utm_campaign: 'palestine-clinic-intent',
      source: 'buyer_intent',
      email: 'person@example.com',
      utm_term: 'x'.repeat(120),
    })).toEqual({
      utm_source: 'google',
      utm_campaign: 'palestine-clinic-intent',
      source: 'buyer_intent',
      utm_term: 'x'.repeat(100),
    });
  });

  it('preserves selected plan and campaign parameters into registration URLs', () => {
    const attribution = attributionFromSearch('?utm_source=google&utm_campaign=clinic-growth&email=x%40test.com');
    expect(isPublicPlanId('advanced')).toBe(true);
    expect(isPublicPlanId('free_trial')).toBe(false);
    expect(resolveMarketingAttribution('', attribution)).toEqual(attribution);
    expect(withMarketingAttribution('/register?plan=advanced', '', attribution))
      .toBe('/register?plan=advanced&utm_source=google&utm_campaign=clinic-growth');
  });

  it('keeps buyer-intent campaign source and content alongside a selected plan', () => {
    const attribution = attributionFromSearch(
      '?source=buyer_intent&utm_source=google&utm_campaign=palestine-clinics&utm_content=after-hours-reception',
    );
    expect(withMarketingAttribution('/register?plan=advanced', '', attribution)).toBe(
      '/register?plan=advanced&utm_source=google&utm_campaign=palestine-clinics&utm_content=after-hours-reception&source=buyer_intent',
    );
  });

  it('does not append attribution to external or unrelated routes', () => {
    expect(withMarketingAttribution('https://example.com/register', '?utm_source=google', {}))
      .toBe('https://example.com/register');
    expect(withMarketingAttribution('/privacy', '?utm_source=google', {})).toBe('/privacy');
  });

  it('preserves campaign attribution when a buyer-intent visitor opens the lead form', () => {
    expect(
      withMarketingAttribution(
        '/?source=buyer_intent&utm_content=after-hours-reception#founding',
        '?utm_source=google&utm_campaign=palestine-clinics',
        {},
      ),
    ).toBe(
      '/?source=buyer_intent&utm_content=after-hours-reception&utm_source=google&utm_campaign=palestine-clinics#founding',
    );
  });

  it('accepts free-channel source values for SEO, AI, outreach, and professional platforms', () => {
    expect(sanitizeMarketingAttribution({
      source: 'google_seo',
      utm_source: 'google',
      utm_campaign: 'free-seo-clinic-acquisition',
    })).toEqual({
      source: 'google_seo',
      utm_source: 'google',
      utm_campaign: 'free-seo-clinic-acquisition',
    });
    expect(sanitizeMarketingAttribution({ source: 'chatgpt' }).source).toBe('chatgpt');
    expect(sanitizeMarketingAttribution({ source: 'gemini' }).source).toBe('gemini');
    expect(sanitizeMarketingAttribution({ source: 'direct_outreach' }).source).toBe('direct_outreach');
    expect(sanitizeMarketingAttribution({ source: 'professional_platform' }).source).toBe('professional_platform');
  });
});

describe('commercial article intent', () => {
  it('identifies articles about clinic software and leaves patient-care topics unchanged', () => {
    expect(isCommercialIntentArticle({ title: 'كيف تختار نظام استقبال ذكي لعيادة الأسنان؟' })).toBe(true);
    expect(isCommercialIntentArticle({ title: 'متى أراجع طبيب الأسنان لألم الضرس؟' })).toBe(false);
  });
});
