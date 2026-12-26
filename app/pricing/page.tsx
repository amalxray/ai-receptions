import type { Metadata } from 'next';
import { LandingContentProvider } from '@/components/landing/LandingContent';
import PricingPageContent from '@/components/landing/PricingPageContent';
import { getLandingPageContent } from '@/lib/services/landingContent';
import { getAppBaseUrl } from '@/lib/communications/links';
import { FOUNDING_SLOTS_TOTAL } from '@/lib/landing/landing-copy';
import { buildBilingualHreflangLinks } from '@/lib/seo/hreflang';

export function generateMetadata(): Metadata {
  const base = getAppBaseUrl();
  const title = 'أسعار Dentairec لعيادات الأسنان';
  const description = `أسعار Dentairec لعيادات الأسنان مع تجربة مجانية 30 يوماً وعرض تأسيسي بسعر ثابت مدى الحياة لأول ${FOUNDING_SLOTS_TOTAL} مشتركاً.`;
  const url = `${base}/pricing`;

  return {
    title,
    description,
    alternates: {
      canonical: url,
      languages: buildBilingualHreflangLinks(url, `${base}/en/pricing`),
    },
    openGraph: {
      url,
      title,
      description,
      type: 'website',
      siteName: 'Dentairec',
      locale: 'ar_PS',
      images: [{ url: `${base}/og-image.png`, width: 1200, height: 630, alt: 'Dentairec' }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [`${base}/og-image.png`],
    },
  };
}

export default async function PricingPage() {
  const copy = await getLandingPageContent();
  return (
    <LandingContentProvider copy={copy}>
      <PricingPageContent />
    </LandingContentProvider>
  );
}
