import type { Metadata } from 'next';
import { getAppBaseUrl } from '@/lib/communications/links';
import { buildBilingualHreflangLinks } from '@/lib/seo/hreflang';

export function englishPublicMetadata(
  arabicPath: string | null,
  englishPath: string,
  options: {
    title: string;
    description: string;
  },
): Metadata {
  const base = getAppBaseUrl();
  const englishUrl = `${base}${englishPath}`;
  return {
    title: options.title,
    description: options.description,
    alternates: {
      canonical: englishUrl,
      ...(arabicPath
        ? { languages: buildBilingualHreflangLinks(`${base}${arabicPath}`, englishUrl) }
        : {}),
    },
    openGraph: {
      url: englishUrl,
      title: options.title,
      description: options.description,
      type: 'website',
      siteName: 'Dentairec',
      locale: 'en_US',
    },
    twitter: {
      card: 'summary_large_image',
      title: options.title,
      description: options.description,
    },
  };
}
