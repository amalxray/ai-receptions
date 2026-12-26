import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PricingSection from '@/components/landing/PricingSection';
import LeadForm from '@/components/landing/LeadForm';
import TestimonialsSection from '@/components/landing/TestimonialsSection';
import UrgencyBar from '@/components/landing/UrgencyBar';
import HowItWorksSection from '@/components/landing/HowItWorksSection';
import ForDoctorsSection from '@/components/landing/ForDoctorsSection';
import PatientArticleCta from '@/components/ask/PatientArticleCta';
import { LandingContentProvider } from '@/components/landing/LandingContent';
import { landingCopy } from '@/lib/landing/landing-copy';
import { captureCurrentMarketingAttribution } from '@/components/analytics/MarketingAnalytics';
import { buildPublicLeadPayload } from '@/lib/analytics/leadCapture';
import {
  planSubscriptionHref,
  pricingRegistrationHref,
  registrationLoginHref,
  subscriptionCheckoutEndpoint,
} from '@/lib/analytics/registrationFlow';
import { withMarketingAttribution } from '@/lib/analytics/marketingAttribution';
import { BUYER_INTENT_SOLUTIONS, buyerIntentHref } from '@/lib/marketing/buyerIntentSolutions';

const analytics = vi.hoisted(() => ({ gtag: vi.fn() }));

beforeEach(() => {
  vi.stubGlobal('React', React);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  analytics.gtag.mockClear();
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

  it('shows listed monthly prices and the approved founding offer without invented discounts', () => {
    const markup = renderToStaticMarkup(createElement(PricingSection));
    expect(markup).toContain('$39');
    expect(markup).toContain('$69');
    expect(markup).toContain('$119');
    expect(markup).toContain('عرض التأسيس — سعر ثابت مدى الحياة لأول 20 مشتركاً');
    expect(markup).not.toMatch(/\$99|\$179|\$299|أول 100 مشترك|مقعداً من أصل 100/);

    const urgencyBar = renderToStaticMarkup(createElement(UrgencyBar));
    expect(urgencyBar).toContain('ابدأ تجربتك المجانية لمدة 30 يوماً.');
    expect(urgencyBar).not.toMatch(/عرض التأسيس|مدى الحياة|مقعداً متبقياً/);
  });

  it('keeps Lahza and Stripe checkout destinations unchanged', () => {
    expect(subscriptionCheckoutEndpoint('lahza')).toBe('/api/payments/lahza/checkout');
    expect(subscriptionCheckoutEndpoint('stripe')).toBe('/api/payments/checkout');
  });
});

describe('landing social proof', () => {
  it('hides the testimonials section when there are no verified testimonials', () => {
    const markup = renderToStaticMarkup(
      createElement(LandingContentProvider, {
        copy: landingCopy,
        children: createElement(TestimonialsSection),
      }),
    );

    expect(markup).not.toContain('آراء أصحاب العيادات');
    expect(markup).not.toContain('99');
  });
});

describe('how-it-works conversion', () => {
  it('sends the primary CTA to registration instead of an email client', () => {
    const markup = renderToStaticMarkup(createElement(HowItWorksSection));

    expect(markup).toContain('href="/register"');
    expect(markup).not.toContain('mailto:support@ai-receptions.com?subject=');
  });

  describe('doctor acquisition conversion', () => {
    it('links clinic-owner content to registration and the commercial solutions hub', () => {
      const markup = renderToStaticMarkup(createElement(ForDoctorsSection));
      expect(markup).toContain('href="/register"');
      expect(markup).toContain('href="/solutions"');
      expect(markup).toContain('ابدأ تجربة عيادتك');
      expect(markup).toContain('استعرض حلول الاستقبال والحجز');
    });
  });
});

describe('campaign attribution and analytics', () => {
  it('routes buyer-intent landing CTAs into registration and the existing lead form', () => {
    expect(BUYER_INTENT_SOLUTIONS.map(({ slug }) => slug)).toEqual([
      'after-hours-reception',
      'dental-appointment-booking',
    ]);
    expect(buyerIntentHref('after-hours-reception', 'register')).toBe(
      '/register?source=buyer_intent&utm_content=after-hours-reception',
    );
    const leadHref = buyerIntentHref('dental-appointment-booking', 'lead');
    expect(withMarketingAttribution(leadHref, '?utm_source=google&utm_campaign=jo-dental', {})).toBe(
      '/?source=buyer_intent&utm_content=dental-appointment-booking&utm_source=google&utm_campaign=jo-dental#founding',
    );
  });

  it('routes patient articles to the public directory without replacing campaign attribution', () => {
    const markup = renderToStaticMarkup(
      createElement(PatientArticleCta, { articleSlug: 'tooth-care-basics' }),
    );
    expect(markup).toContain('href="/discover"');
    expect(markup).toContain('href="/ask"');
    expect(markup).toContain('استكشف دليل الأطباء والمراكز');
    expect(markup).toContain('افتح مساعد سنّي');
    expect(markup).not.toContain('utm_source');
  });

  it('preserves the 24/7 intelligent receptionist and confirms completed bookings accurately', async () => {
    const { readFileSync } = await import('node:fs');
    const askClient = readFileSync('components/ask/AskClient.tsx', 'utf8');
    const doctorPage = readFileSync('app/d/[slug]/page.tsx', 'utf8');
    const bookingPage = readFileSync('app/book/page.tsx', 'utf8');
    const confirmationCard = readFileSync('components/public/BookingConfirmationCard.tsx', 'utf8');

    expect(askClient).toContain("on('fun_facts') && funFacts.length > 0");
    expect(askClient).toContain('على مدار الساعة');
    expect(askClient).toContain('تأكيد الموعد عند اكتمال الحجز بنجاح');
    expect(askClient).not.toMatch(/30 ثانية|بياناتك مشفرة|الماء البارد يخفف الألم/);
    expect(doctorPage).toContain('عرض خيارات الحجز');
    expect(doctorPage).toContain('تحدث مع الاستقبال الذكي');
    expect(doctorPage).toContain('على مدار الساعة');
    expect(bookingPage).toContain("trackMarketingEvent('patient_booking_request_submitted'");
    expect(bookingPage).not.toContain("trackMarketingEvent('patient_booking_request_submitted', { patient");
    expect(confirmationCard).toContain("appointmentStatus !== 'confirmed'");
    expect(confirmationCard).toContain("t('confirmedSuccess')");
  });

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
    expect(withMarketingAttribution('/en/register?plan=advanced', '', attribution)).toBe(
      '/en/register?plan=advanced&utm_source=google&utm_campaign=palestine-clinics&source=ask_article',
    );
    expect(withMarketingAttribution('/en/login?registered=1&plan=advanced', '', attribution)).toBe(
      '/en/login?registered=1&plan=advanced&utm_source=google&utm_campaign=palestine-clinics&source=ask_article',
    );
  });

  it('dispatches commercial events without personal details and mounts GA only once site-wide', async () => {
    vi.stubEnv('NEXT_PUBLIC_GA_ID', 'G-TEST');
    vi.stubGlobal('window', {
      localStorage: { getItem: () => 'granted' },
      gtag: analytics.gtag,
    });
    const { trackMarketingEvent } = await import('@/lib/analytics/marketingEvents');
    trackMarketingEvent('pricing_plan_click', { plan_id: 'advanced' });
    trackMarketingEvent('registration_started', { plan_id: 'advanced' });
    trackMarketingEvent('registration_completed', { plan_id: 'advanced', activity_type: 'clinic' });
    trackMarketingEvent('contact_request_submitted', {
      country: 'PS',
      need: 'ai_reception',
      lead_source: 'buyer_intent',
    });
    trackMarketingEvent('commercial_article_cta_click', { article_slug: 'clinic-ai-reception' });
    trackMarketingEvent('patient_discovery_cta_click', { article_slug: 'tooth-care-basics' });
    trackMarketingEvent('patient_booking_request_submitted', { activity_type: 'clinic' });
    trackMarketingEvent('buyer_intent_cta_click', {
      solution: 'after-hours-reception',
      destination: 'register',
    });
    trackMarketingEvent('begin_checkout', {
      plan_id: 'advanced',
      payment_gateway: 'stripe',
    });
    expect(analytics.gtag).toHaveBeenCalledTimes(9);
    expect(analytics.gtag.mock.calls.map(([, eventName]) => eventName)).toEqual([
      'pricing_plan_click',
      'registration_started',
      'registration_completed',
      'contact_request_submitted',
      'commercial_article_cta_click',
      'patient_discovery_cta_click',
      'patient_booking_request_submitted',
      'buyer_intent_cta_click',
      'begin_checkout',
    ]);
    expect(analytics.gtag).toHaveBeenCalledWith(
      'event',
      'registration_completed',
      { plan_id: 'advanced', activity_type: 'clinic' },
    );
    expect(analytics.gtag).toHaveBeenCalledWith(
      'event',
      'begin_checkout',
      { plan_id: 'advanced', payment_gateway: 'stripe' },
    );

    const { readFileSync } = await import('node:fs');
    const rootLayout = readFileSync('app/layout.tsx', 'utf8');
    const askChat = readFileSync('components/ask/AskChat.tsx', 'utf8');
    const consentComponent = readFileSync('components/analytics/AnalyticsConsent.tsx', 'utf8');
    expect(rootLayout.match(/<AnalyticsConsent\b/g)).toHaveLength(1);
    expect(rootLayout).toContain('<Suspense fallback={null}>');
    expect(consentComponent).toContain('googletagmanager.com/gtag/js');
    expect(consentComponent).toContain('send_page_view: false');
    expect(consentComponent).toContain("gtag('event', 'page_view'");
    expect(askChat).toContain("trackMarketingEvent('chat_started'");
    expect(askChat).not.toContain('sendGAEvent');
  });

  it('does not dispatch marketing events before analytics consent', async () => {
    vi.stubEnv('NEXT_PUBLIC_GA_ID', 'G-TEST');
    vi.stubGlobal('window', {
      localStorage: { getItem: () => null },
      gtag: analytics.gtag,
    });

    const { trackMarketingEvent } = await import('@/lib/analytics/marketingEvents');
    trackMarketingEvent('registration_started', { plan_id: 'advanced' });

    expect(analytics.gtag).not.toHaveBeenCalled();
  });

  it('does not dispatch after consent is denied', async () => {
    vi.stubEnv('NEXT_PUBLIC_GA_ID', 'G-TEST');
    vi.stubGlobal('window', {
      localStorage: { getItem: () => 'denied' },
      gtag: analytics.gtag,
    });

    const { trackMarketingEvent } = await import('@/lib/analytics/marketingEvents');
    trackMarketingEvent('registration_started', { plan_id: 'advanced' });

    expect(analytics.gtag).not.toHaveBeenCalled();
  });
});

describe('public lead form payload', () => {
  it('uses contact-focused copy and builds the API shape with market and campaign details', () => {
    const markup = renderToStaticMarkup(createElement(LeadForm));
    expect(markup).toContain('id="lead-country"');
    expect(markup).toContain('id="lead-city"');
    expect(markup).toContain('id="lead-need"');
    expect(markup).toContain('value="QA"');
    expect(markup).toContain('value="OM"');
    expect(markup).toContain('اطلب عرضاً توضيحياً لعيادتك');
    expect(markup).not.toMatch(/أول 100|ثبّت سعرك مدى الحياة|احجز مكانك/);

    expect(buildPublicLeadPayload({
      name: '  Clinic Owner ',
      phone: ' +970590000000 ',
      email: '',
      country: 'PS',
      city: '  Nablus ',
      need: 'ai_reception',
      attribution: { utm_source: 'google', source: 'buyer_intent' },
    })).toEqual({
      name: 'Clinic Owner',
      phone: '+970590000000',
      source: 'landing_page_contact',
      metadata: {
        market_country: 'PS',
        market_city: 'Nablus',
        need: 'ai_reception',
        attribution: { utm_source: 'google', source: 'buyer_intent' },
      },
    });
  });
});
