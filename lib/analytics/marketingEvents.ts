'use client';

import { sendGa4Event } from '@/lib/analytics/ga4SessionId';

type MarketingEvent =
  | 'pricing_plan_click'
  | 'registration_started'
  | 'registration_completed'
  | 'contact_request_submitted'
  | 'commercial_article_cta_click'
  | 'patient_discovery_cta_click'
  | 'patient_booking_request_submitted'
  | 'location_set'
  | 'chat_started'
  | 'clinics_suggested'
  | 'buyer_intent_cta_click'
  | 'begin_checkout';

export function trackMarketingEvent(
  eventName: MarketingEvent,
  parameters: Record<string, string | number | boolean> = {},
): void {
  if (!process.env.NEXT_PUBLIC_GA_ID) return;
  sendGa4Event(eventName, parameters);
}
