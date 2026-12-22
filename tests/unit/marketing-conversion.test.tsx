import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PricingSection from '@/components/landing/PricingSection';
import LeadForm from '@/components/landing/LeadForm';
import { captureCurrentMarketingAttribution } from '@/components/analytics/MarketingAnalytics';
import { buildPublicLeadPayload } from '@/lib/analytics/leadCapture';
import {
  planSubscriptionHref,
  pricingRegistrationHref,
  registrationLoginHref,
  subscriptionCheckoutEndpoint,
} from '@/lib/analytics/registrationFlow';
import { withMarketingAttribution } from '@/lib/analytics/marketingAttribution';

const analytics = vi.hoisted(() => ({ sendGAEvent: vi.fn() }));
vi.mock('@next/third-parties/google', () => ({ sendGAEvent: analytics.sendGAEvent }));

beforeEach(() => {
  vi.stubGlobal('React', React);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  analytics.sendGAEvent.mockClear();
});

describe('pricing to subscription journey', () => {
  it('renders package links with their plan IDs and carries the plan through registration and login', () => {
    const markup = renderToStaticMarkup(createElement(PricingSection));
    for (const plan of ['basic', 'advanced', 'center'] as const) {
      expect(markup).toContain(`href="${pricingRegistrationHref(plan)}"`);
      const loginUrl = registrationLoginHref(plan, true);
      expect(new URLSearchParams(loginUrl.split('?')[1]).get('plan')).toBe(plan);
      expect(planSubscriptionHref('clinic-one', plan)).toBe(
        `/dashboard/clinic-one/subscription?plan=${plan}`,
      );
    }

    expect(registrationLoginHref('advanced', true)).toBe('/login?registered=1&plan=advanced');
  });

  it('keeps Lahza and Stripe checkout destinations unchanged', () => {
    expect(subscriptionCheckoutEndpoint('lahza')).toBe('/api/payments/lahza/checkout');
    expect(subscriptionCheckoutEndpoint('stripe')).toBe('/api/payments/checkout');
  });
});

describe('campaign attribution and analytics', () => {
  it('captures UTM and source values, then preserves them alongside the selected plan', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('window', {
      location: { search: '?utm_source=google&utm_campaign=palestine-clinics&source=ask_article&email=private' },
      sessionStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    });

    const attribution = captureCurrentMarketingAttribution();
    expect(attribution).toEqual({
      utm_source: 'google',
      utm_campaign: 'palestine-clinics',
      source: 'ask_article',
    });
    expect(JSON.parse(values.get('dentairec-marketing-attribution') ?? 'null')).toEqual(attribution);
    expect(withMarketingAttribution('/register?plan=advanced', '', attribution)).toBe(
      '/register?plan=advanced&utm_source=google&utm_campaign=palestine-clinics&source=ask_article',
    );
  });

  it('dispatches commercial events without personal details and mounts GA only once site-wide', async () => {
    vi.stubEnv('NEXT_PUBLIC_GA_ID', 'G-TEST');
    const { trackMarketingEvent } = await import('@/lib/analytics/marketingEvents');
    trackMarketingEvent('pricing_plan_click', { plan_id: 'advanced' });
    trackMarketingEvent('registration_started', { plan_id: 'advanced' });
    trackMarketingEvent('registration_completed', { plan_id: 'advanced', activity_type: 'clinic' });
    trackMarketingEvent('contact_request_submitted', {
      country: 'PS',
      need: 'ai_reception',
      lead_source: 'landing_page_founding_offer',
    });
    trackMarketingEvent('commercial_article_cta_click', { article_slug: 'clinic-ai-reception' });
    expect(analytics.sendGAEvent).toHaveBeenCalledTimes(5);
    expect(analytics.sendGAEvent.mock.calls.map(([, eventName]) => eventName)).toEqual([
      'pricing_plan_click',
      'registration_started',
      'registration_completed',
      'contact_request_submitted',
      'commercial_article_cta_click',
    ]);
    expect(analytics.sendGAEvent).toHaveBeenCalledWith(
      'event',
      'registration_completed',
      { plan_id: 'advanced', activity_type: 'clinic' },
    );

    const { readFileSync } = await import('node:fs');
    const rootLayout = readFileSync('app/layout.tsx', 'utf8');
    const askClient = readFileSync('components/ask/AskClient.tsx', 'utf8');
    expect(rootLayout.match(/<GoogleAnalytics\b/g)).toHaveLength(1);
    expect(askClient).not.toContain('GoogleAnalytics');
  });
});

describe('public lead form payload', () => {
  it('renders market fields and builds the API shape with market and campaign details', () => {
    const markup = renderToStaticMarkup(createElement(LeadForm));
    expect(markup).toContain('id="lead-country"');
    expect(markup).toContain('id="lead-city"');
    expect(markup).toContain('id="lead-need"');
    expect(markup).toContain('value="QA"');
    expect(markup).toContain('value="OM"');

    expect(buildPublicLeadPayload({
      name: '  Clinic Owner ',
      phone: ' +970590000000 ',
      email: '',
      country: 'PS',
      city: '  Nablus ',
      need: 'ai_reception',
      attribution: { utm_source: 'google', source: 'landing_page' },
    })).toEqual({
      name: 'Clinic Owner',
      phone: '+970590000000',
      source: 'landing_page_founding_offer',
      metadata: {
        market_country: 'PS',
        market_city: 'Nablus',
        need: 'ai_reception',
        attribution: { utm_source: 'google', source: 'landing_page' },
      },
    });
  });
});
