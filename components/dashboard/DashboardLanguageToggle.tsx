'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useClinicContext } from '@/lib/useClinicContext';

export function shouldShowDashboardLanguageToggle(clinicSlug: string | null | undefined): boolean {
  return clinicSlug === 'hala-clinic';
}

export function writeDashboardLocaleCookie(
  locale: 'ar' | 'en',
  protocol: string,
  writeCookie: (cookie: string) => void,
  reload: () => void
): void {
  const secure = protocol === 'https:' ? '; Secure' : '';
  writeCookie(`NEXT_LOCALE=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`);
  reload();
}

export default function DashboardLanguageToggle() {
  const { clinicSlug } = useClinicContext();
  const locale = useLocale();
  const t = useTranslations('dashboard');

  if (!shouldShowDashboardLanguageToggle(clinicSlug)) return null;

  const nextLocale = locale === 'en' ? 'ar' : 'en';
  const label = locale === 'en' ? t('switchToArabic') : t('switchToEnglish');

  return (
    <button
      type="button"
      onClick={() =>
        writeDashboardLocaleCookie(
          nextLocale,
          window.location.protocol,
          (cookie) => {
            document.cookie = cookie;
          },
          () => window.location.reload()
        )
      }
      aria-label={label}
      className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm font-semibold text-slate-200 transition hover:border-cyan-500/60 hover:text-white"
    >
      <span aria-hidden="true">🌐</span>
      <span>{label}</span>
    </button>
  );
}
