import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { loadClinicLocalization } from '@/lib/clinic/localization';
import { resolvePublicClinic } from '@/lib/services/clinics';
import { resolveRequestLocale } from '@/lib/i18n/tenant';
import ar from '@/messages/ar.json';
import en from '@/messages/en.json';

export default getRequestConfig(async () => {
  const requestHeaders = headers();
  const hostname =
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host') ?? '';

  const locale = await resolveRequestLocale(
    hostname,
    async () => cookies().get('NEXT_LOCALE')?.value,
    async () => {
      const clinic = await resolvePublicClinic({ slug: 'hala-clinic' });
      if (!clinic) return undefined;
      return (await loadClinicLocalization(clinic.id)).locale;
    }
  );

  return {
    locale,
    messages: locale === 'en' ? en : ar,
  };
});
