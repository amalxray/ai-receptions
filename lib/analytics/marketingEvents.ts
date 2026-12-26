'use client';

import { sendGAEvent } from '@next/third-parties/google';
import { hasAnalyticsConsent } from '@/lib/analytics/ga4SessionId';

type MarketingEvent =
  | 'pricing_plan_click'
  | 'registration_started'
  | 'registration_completed'
  | 'contact_request_submitted'
  | 'commercial_article_cta_click'
  | 'patient_discovery_cta_click'
  | 'patient_booking_request_submitted'
  | 'buyer_intent_cta_click'
  | 'begin_checkout';

export function trackMarketingEvent(
  eventName: MarketingEvent,
  parameters: Record<string, string | number | boolean> = {},
): void {
  if (!process.env.NEXT_PUBLIC_GA_ID || !hasAnalyticsConsent()) return;
  sendGAEvent('event', eventName, parameters);
}
