import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import BuyerIntentLanding from '@/components/marketing/BuyerIntentLanding';
import { getAppBaseUrl } from '@/lib/communications/links';
import { BUYER_INTENT_SOLUTIONS, getBuyerIntentSolution } from '@/lib/marketing/buyerIntentSolutions';
import { buildBilingualHreflangLinks } from '@/lib/seo/hreflang';

export const dynamicParams = false;

export function generateStaticParams() {
  return BUYER_INTENT_SOLUTIONS.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  const solution = getBuyerIntentSolution(params.slug);
  if (!solution) return { title: 'الصفحة غير موجودة', robots: { index: false, follow: false } };
  const base = getAppBaseUrl();
  return {
    title: solution.metaTitle,
    description: solution.description,
    alternates: {
      canonical: `${base}/solutions/${solution.slug}`,
      ...(solution.slug === 'after-hours-reception'
        ? {
            languages: buildBilingualHreflangLinks(
              `${base}/solutions/${solution.slug}`,
              `${base}/en/solutions/${solution.slug}`,
            ),
          }
        : {}),
    },
    openGraph: {
      url: `${base}/solutions/${solution.slug}`,
      title: solution.metaTitle,
      description: solution.description,
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: solution.metaTitle,
      description: solution.description,
    },
  };
}

export default function BuyerIntentSolutionPage({ params }: { params: { slug: string } }) {
  const solution = getBuyerIntentSolution(params.slug);
  if (!solution) notFound();
  return <BuyerIntentLanding solution={solution} />;
}
