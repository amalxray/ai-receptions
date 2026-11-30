'use client';

import React from 'react';
import { useLocale, useTranslations } from 'next-intl';

export function shouldShowLanguageToggle(slug: string): boolean {
  return slug === 'hala-clinic';
}

export type LanguageToggleRuntime = {
  protocol: string;
  writeCookie: (cookie: string) => void;
  reload: () => void;
};

/** Shared by the button's click handler and the unit interaction test. */
export function handleLanguageToggleClick(
  nextLocale: 'ar' | 'en',
  runtime: LanguageToggleRuntime
): void {
  const secure = runtime.protocol === 'https:' ? '; Secure' : '';
  runtime.writeCookie(
    `NEXT_LOCALE=${nextLocale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
  );
  runtime.reload();
}

export default function LanguageToggle({ slug }: { slug: string }) {
  const locale = useLocale();
  const t = useTranslations('publicPage');

  if (!shouldShowLanguageToggle(slug)) return null;

  const nextLocale = locale === 'en' ? 'ar' : 'en';
  const label = `🌐 ${locale === 'en' ? t('switchToArabic') : t('switchToEnglish')}`;

  function switchLanguage() {
    handleLanguageToggleClick(nextLocale, {
      protocol: window.location.protocol,
      writeCookie: (cookie) => {
        document.cookie = cookie;
      },
      reload: () => window.location.reload(),
    });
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
