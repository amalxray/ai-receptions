import type { Metadata } from 'next';
import LandingPage from '@/components/landing/LandingPage';
import { LandingContentProvider } from '@/components/landing/LandingContent';
import { getLandingPageContent, getLandingPageOrder } from '@/lib/services/landingContent';
import { getLandingPageMedia } from '@/lib/services/landingPageMedia';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { localStorageImageUrl } from '@/lib/media/localStorageImages';
import { logEvent } from '@/lib/server/logging';
import { getAppBaseUrl } from '@/lib/communications/links';
import { buildBilingualHreflangLinks } from '@/lib/seo/hreflang';
import { buildSoftwareApplicationSchema } from '@/lib/seo/softwareApplicationSchema';

/** ISR — CMS edits from /admin/landing-page go live within 30 seconds. */
export const revalidate = 30;

export async function generateMetadata(): Promise<Metadata> {
  const copy = (await getLandingPageContent()) as {
    seo?: { title?: string; description?: string; og_image?: string };
    brand?: { name?: string; tagline?: string };
  };
  const title = copy.seo?.title?.trim().replace(/AI-Receptions/g, 'Dentairec') ||
    `Dentairec — ${copy.brand?.tagline ?? 'موظفة الاستقبال الرقمية لعيادتك'}`;
  const description = copy.seo?.description?.trim()
    || 'Dentairec helps dental clinics answer patient questions through clinic-configured web chat and organize appointment requests using their published services and availability.';
  const ogImage = copy.seo?.og_image?.trim() || undefined;
  const base = getAppBaseUrl();
  const socialImage = ogImage ?? `${base}/og-image.png`;
  return {
    title,
    description,
    alternates: {
      canonical: `${base}/`,
      languages: buildBilingualHreflangLinks(`${base}/`, `${base}/en`),
    },
    openGraph: {
      url: `${base}/`,
      title,
      description,
      type: 'website',
      siteName: 'Dentairec',
      locale: 'ar_PS',
      images: [{ url: socialImage, width: 1200, height: 630, alt: 'Dentairec' }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [socialImage],
    },
  };
}

export default async function Home() {
  const [copy, { data: galleryRows }, sectionOrder, imagingMedia] = await Promise.all([
    getLandingPageContent(),
    supabaseAdmin
      .from('platform_gallery')
      .select('id, title, image_url, video_url, category, media_type')
      .eq('scope', 'main_site')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .limit(12),
    getLandingPageOrder(),
    getLandingPageMedia()
      .catch((error) => {
        logEvent('landing_imaging_analysis_media_unavailable', {
          error: error instanceof Error ? error.message : String(error),
        }, 'warn');
        return null;
      }),
  ]);

  const galleryImages = (galleryRows ?? [])
    .filter((it) => (it.media_type ?? 'image') === 'image' && it.image_url)
    .map((it) => ({ ...it, image_url: localStorageImageUrl(it.image_url) ?? it.image_url }));
  const galleryVideos = (galleryRows ?? []).filter((it) => it.media_type === 'video' && it.video_url);

  return (
    <LandingContentProvider copy={copy}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(buildSoftwareApplicationSchema('ar')).replace(/</g, '\\u003c'),
        }}
      />
      <LandingPage
        galleryImages={galleryImages}
        galleryVideos={galleryVideos}
        sectionOrder={sectionOrder}
        imagingAnalysisMedia={imagingMedia?.imaging_ai_analysis ?? null}
        imagingFallbackMedia={imagingMedia?.imaging_panorama_preview ?? null}
      />
    </LandingContentProvider>
  );
}
