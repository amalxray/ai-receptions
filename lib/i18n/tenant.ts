import { tenantSlugFromHostname } from '@/lib/vercel/domains';

export const SUPPORTED_LOCALES = ['ar', 'en'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export function isSupportedLocale(locale: string | undefined): locale is SupportedLocale {
  return locale === 'ar' || locale === 'en';
}

export function isI18nEnabledForHost(hostname: string): boolean {
  return tenantSlugFromHostname(hostname) === 'hala-clinic';
}

export function isI18nEnabledForDashboard(slug: string | undefined): boolean {
  return slug === 'hala-clinic';
}

export async function resolveRequestLocale(
  hostname: string,
  readCookieLocale: () => Promise<string | undefined>,
  readClinicLocale: () => Promise<string | undefined>,
  dashboardClinicSlug?: string
): Promise<SupportedLocale> {
  if (!isI18nEnabledForHost(hostname) && !isI18nEnabledForDashboard(dashboardClinicSlug)) {
    return 'ar';
  }

  const cookieLocale = await readCookieLocale();
  if (isSupportedLocale(cookieLocale)) {
    return cookieLocale;
  }

  const clinicLocale = await readClinicLocale();
  return isSupportedLocale(clinicLocale) ? clinicLocale : 'ar';
}
