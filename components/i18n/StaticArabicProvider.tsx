'use client';

import { NextIntlClientProvider } from 'next-intl';
import arMessages from '@/messages/ar.json';

export default function StaticArabicProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale="ar" messages={arMessages}>
      {children}
    </NextIntlClientProvider>
  );
}
