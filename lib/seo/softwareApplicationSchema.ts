import { getAppBaseUrl } from '@/lib/communications/links';

export type PlatformLocale = 'ar' | 'en';

export function buildSoftwareApplicationSchema(locale: PlatformLocale) {
  const description = locale === 'en'
    ? 'Dentairec is web-based software for dental clinics. It provides a clinic-configured web chat for patient questions and organizes appointment requests using the clinic’s published services and availability. It does not receive phone calls.'
    : 'Dentairec برنامج ويب لعيادات الأسنان. يوفّر محادثة تضبطها العيادة لاستفسارات المرضى، ويساعد على تنظيم طلبات المواعيد وفق الخدمات والتوفر المنشورين للعيادة. لا يستقبل المكالمات الهاتفية.';

  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Dentairec',
    url: `${getAppBaseUrl()}/`,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    description,
  };
}
