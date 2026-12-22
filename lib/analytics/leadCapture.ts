import type { MarketingAttribution } from '@/lib/analytics/marketingAttribution';

export type PublicLeadFormValues = {
  name: string;
  phone: string;
  email: string;
  country: string;
  city: string;
  need: string;
  attribution: MarketingAttribution;
};

export function buildPublicLeadPayload(values: PublicLeadFormValues) {
  const email = values.email.trim();
  return {
    name: values.name.trim(),
    phone: values.phone.trim(),
    ...(email ? { email } : {}),
    source: 'landing_page_founding_offer' as const,
    metadata: {
      market_country: values.country,
      market_city: values.city.trim(),
      need: values.need,
      attribution: values.attribution,
    },
  };
}
