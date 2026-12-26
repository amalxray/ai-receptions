import type { Metadata } from 'next';
import { getAppBaseUrl } from '@/lib/communications/links';
import { buildBilingualHreflangLinks } from '@/lib/seo/hreflang';

const base = getAppBaseUrl();

export const metadata: Metadata = {
  alternates: {
    canonical: `${base}/login`,
    languages: buildBilingualHreflangLinks(`${base}/login`, `${base}/en/login`),
  },
  robots: { index: false, follow: true, noarchive: true },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
