export const MARKETING_ATTRIBUTION_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'gclid',
  'gbraid',
  'wbraid',
  'source',
] as const;

export type MarketingAttribution = Partial<Record<(typeof MARKETING_ATTRIBUTION_KEYS)[number], string>>;
export type PublicPlanId = 'basic' | 'advanced' | 'center';
export type FreeAcquisitionSource =
  | 'google_seo'
  | 'chatgpt'
  | 'gemini'
  | 'direct_outreach'
  | 'professional_platform';

const PUBLIC_PLAN_IDS = new Set<PublicPlanId>(['basic', 'advanced', 'center']);
const FREE_ACQUISITION_SOURCES = new Set<FreeAcquisitionSource>([
  'google_seo',
  'chatgpt',
  'gemini',
  'direct_outreach',
  'professional_platform',
]);

export function isFreeAcquisitionSource(value: string | null | undefined): value is FreeAcquisitionSource {
  return Boolean(value && FREE_ACQUISITION_SOURCES.has(value as FreeAcquisitionSource));
}

export function isPublicPlanId(value: string | null | undefined): value is PublicPlanId {
  return Boolean(value && PUBLIC_PLAN_IDS.has(value as PublicPlanId));
}

export function sanitizeMarketingAttribution(value: unknown): MarketingAttribution {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

  const input = value as Record<string, unknown>;
  const attribution: MarketingAttribution = {};
  for (const key of MARKETING_ATTRIBUTION_KEYS) {
    const item = input[key];
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 100);
    if (clean) attribution[key] = clean;
    if (
      key === 'source'
      && !['ask_article', 'landing_page', 'pricing_page', 'buyer_intent'].includes(clean)
      && !FREE_ACQUISITION_SOURCES.has(clean as FreeAcquisitionSource)
    ) {
      delete attribution.source;
    }
  }
  return attribution;
}

export function attributionFromSearch(search: string): MarketingAttribution {
  const params = new URLSearchParams(search);
  const values: Record<string, string> = {};
  for (const key of MARKETING_ATTRIBUTION_KEYS) {
    const value = params.get(key);
    if (value) values[key] = value;
  }
  return sanitizeMarketingAttribution(values);
}

export function resolveMarketingAttribution(search: string, stored: unknown): MarketingAttribution {
  const current = attributionFromSearch(search);
  return Object.keys(current).length ? current : sanitizeMarketingAttribution(stored);
}

export function withMarketingAttribution(href: string, search: string, stored: unknown): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const url = new URL(href, 'https://dentairec.invalid');
  const isLeadFormLink = url.pathname === '/' && url.hash === '#founding';
  if (
    url.pathname !== '/register'
    && url.pathname !== '/login'
    && url.pathname !== '/en/register'
    && url.pathname !== '/en/login'
    && !isLeadFormLink
  ) return href;

  const attribution = resolveMarketingAttribution(search, stored);
  for (const [key, value] of Object.entries(attribution)) {
    if (value && !url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}
