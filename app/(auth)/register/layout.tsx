import type { Metadata } from 'next';
import { getAppBaseUrl } from '@/lib/communications/links';
import { buildBilingualHreflangLinks } from '@/lib/seo/hreflang';

const base = getAppBaseUrl();

export const metadata: Metadata = {
  title: 'إنشاء حساب في Dentairec',
  description: 'أنشئ حساب عيادتك وابدأ تجربة Dentairec المجانية لمدة 30 يوماً.',
  alternates: {
    canonical: `${base}/register`,
    languages: buildBilingualHreflangLinks(`${base}/register`, `${base}/en/register`),
  },
  openGraph: {
    url: `${base}/register`,
    title: 'إنشاء حساب في Dentairec',
    description: 'أنشئ حساب عيادتك وابدأ تجربة Dentairec المجانية لمدة 30 يوماً.',
    type: 'website',
    siteName: 'Dentairec',
  },
  twitter: {
    card: 'summary',
    title: 'إنشاء حساب في Dentairec',
    description: 'أنشئ حساب عيادتك وابدأ تجربة Dentairec المجانية لمدة 30 يوماً.',
  },
};

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
