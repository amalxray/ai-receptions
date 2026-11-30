'use client';

import React from 'react';
import { useLocale, useTranslations } from 'next-intl';

export function shouldShowLanguageToggle(slug: string): boolean {
  return slug === 'hala-clinic';
}

export default function LanguageToggle({ slug }: { slug: string }) {
  const locale = useLocale();
  const t = useTranslations('publicPage');

  if (!shouldShowLanguageToggle(slug)) return null;

  const nextLocale = locale === 'en' ? 'ar' : 'en';
  const label = `🌐 ${locale === 'en' ? t('switchToArabic') : t('switchToEnglish')}`;

  function switchLanguage() {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `NEXT_LOCALE=${nextLocale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    window.location.reload();
  }

  return (
    <button
      type="button"
      onClick={switchLanguage}
      className="rounded-full border border-slate-200 bg-white/90 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-cyan-400 hover:text-cyan-700"
      aria-label={locale === 'en' ? t('switchToArabic') : t('switchToEnglish')}
    >
      {label}
    </button>
  );
}
