'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import arMessages from '@/messages/ar.json';
import enMessages from '@/messages/en.json';

export default function PublicClinicLocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<'ar' | 'en'>('ar');

  useEffect(() => {
    const cookieLocale = /(?:^|;\s*)NEXT_LOCALE=(ar|en)(?:;|$)/.exec(document.cookie)?.[1];
    if (cookieLocale === 'ar' || cookieLocale === 'en') setLocale(cookieLocale);
  }, []);

  return (
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? enMessages : arMessages}>
      {children}
    </NextIntlClientProvider>
  );
}
