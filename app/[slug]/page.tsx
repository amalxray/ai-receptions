import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { getActivityPublicSpace, type ActivityPublicSpace } from '@/lib/services/activityPublicSpace';
import { currencyForCountry } from '@/lib/clinic/localization';
import { brandMetadataIcons, PLATFORM_VIEWPORT } from '@/lib/services/pwaManifest';
import { requestCache } from '@/lib/server/requestCache';
import { logEvent } from '@/lib/server/logging';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getClinicSubscriptionAccess } from '@/lib/subscription/access';
import { buildClinicSocialMetadata } from '@/lib/seo/clinicSocialMetadata';
import {
  buildClinicFaqItems,
  buildClinicSchema,
  buildFaqJsonLd,
  sanitizePublicSocialLinks,
} from '@/lib/services/doctorJsonLd';
import {
  buildClinicReviewsJsonLd,
  getClinicReviewsForPublic,
  getClinicReviewsStats,
} from '@/lib/services/reviewsService';
import ReviewsSection from '@/components/public/ReviewsSection';
import { ClinicPublicSpace } from '@/components/public/ClinicPublicSpace';
import { ImagingPublicSpace } from '@/components/public/ImagingPublicSpace';
import { DentalLabPublicSpace } from '@/components/public/DentalLabPublicSpace';
import InstallPWA from '@/components/pwa/InstallPWA';
import PublicServicesCard from '@/components/public/PublicServicesCard';
import { shouldShowGoogleReviewButton } from '@/lib/services/googleReviewSettings';
import { displayPublicClinicName, extractClinicNameFromWelcomeTicker } from '@/lib/services/askClinicPresentation';
import { ACTIVITY_TYPE_LABELS_AR } from '@/lib/services/activityTypes';
import arMessages from '@/messages/ar.json';

/**
 * Digital Healthcare Space — CANONICAL public space route (Phase E).
 *
 *   /{slug}  →  resolve tenant  →  activity_type  →
 *               activity-specific public space (Clinic / Imaging / Dental Lab)
 *
 * Legacy `/c/{slug}` remains a compatibility route (no longer canonical):
 * it renders the same tenant but with canonical → /{slug} + robots noindex,
 * so the canonical identity consolidates here without breaking existing links.
 *
 * Shared tenant identity (clinics.activity_type) is the single discriminator.
 * Domain catalogs (imaging_services/lab_services) are additive & tenant-scoped.
 */

/** Public tenant pages are regenerated every five minutes. */
export const revalidate = 300;

export type ActivitySpacePageProps = { params: { slug: string } };

/** Build tenant pages on first visit and cache each slug independently. */
export async function generateStaticParams(): Promise<ActivitySpacePageProps['params'][]> {
  return [];
}

/**
 * Request-scoped memoization (`lib/server/requestCache`) — `generateMetadata`,
 * `generateViewport` and the page render in ONE request, and the space costs
 * several queries. Without it the resolver runs three times while generating a
 * page, even though the generated HTML is cached between visits.
 */
const loadSpace = requestCache(getActivityPublicSpace);

function getPublicClinicName(space: ActivityPublicSpace): string {
  const welcomeClinicName = space.slug === 'hala-clinic'
    ? extractClinicNameFromWelcomeTicker(arMessages.publicPage.welcomeTicker, 'ar')
    : null;
  return welcomeClinicName
    ?? displayPublicClinicName(space.name, space.activityType, ACTIVITY_TYPE_LABELS_AR[space.activityType]);
}

/**
 * PHASE 2 — reviews (stats + latest items) memoized for ONE request; the
 * service itself keeps a 5-min TTL cache, so the five-minute ISR window stays cheap.
 */
const loadReviews = requestCache(async (clinicId: string) => {
  const [stats, items] = await Promise.all([
    getClinicReviewsStats(clinicId),
    getClinicReviewsForPublic(clinicId),
  ]);
  return { stats, items };
});

export async function generateMetadata({ params }: ActivitySpacePageProps): Promise<Metadata> {
  const space = await loadSpace(params.slug);
  if (!space) {
    return { title: 'غير موجودة', robots: { index: false, follow: false } };
  }
  const displayName = getPublicClinicName(space);
  // `space.pageUrl` is readiness-resolved by the service (P1): the tenant
  // subdomain when its host is registered on the Vercel project, else the
  // reachable `/c/{slug}` compatibility page. A canonical tag must point at a
  // URL a crawler can actually fetch, so the service value is reused verbatim
  // (single lookup — canonical, og:url and JSON-LD can never disagree).
  const canonical = space.pageUrl;
  const description =
    space.description ??
    `${displayName} — ${space.city ?? ''} ${space.area ?? ''}`.trim();
  const socialMetadata = buildClinicSocialMetadata({
    title: displayName,
    description,
    url: canonical,
    clinicName: displayName,
    logoUrl: space.logoSourceUrl,
  });
  return {
    title: displayName,
    description,
    // PWA install identity = THIS clinic, not the platform: Android/Chrome read
    // the host-resolved `/manifest.json`, iOS reads the tags below — Safari never
    // reads a manifest for "Add to Home Screen" (see `brandMetadataIcons`).
    applicationName: displayName,
    appleWebApp: { capable: true, title: displayName, statusBarStyle: 'default' },
    icons: brandMetadataIcons(space.logo),
    alternates: { canonical },
    robots: { index: true, follow: true },
    ...socialMetadata,
  };
}

/**
 * PWA — the standalone status bar / iOS theme color carries the CLINIC's primary
 * color (the same bounded theme the page renders), not the platform emerald.
 * Everything else is inherited from PLATFORM_VIEWPORT (#40 mobile contract).
 */
export async function generateViewport({ params }: ActivitySpacePageProps): Promise<Viewport> {
  const space = await loadSpace(params.slug);
  if (!space) return PLATFORM_VIEWPORT;
  return { ...PLATFORM_VIEWPORT, themeColor: space.theme.primary_color };
}

/** AEO/GEO — per-tenant structured data: MedicalClinic (clinic / imaging
 *  center) or MedicalBusiness (dental lab), built ONLY from public fields.
 *  PHASE 2 — when the clinic reached the review threshold its AggregateRating
 *  and latest reviews are merged in (null below threshold → nothing added). */
function buildSpaceJsonLd(
  space: ActivityPublicSpace,
  reviews: Awaited<ReturnType<typeof loadReviews>> | null,
  displayName: string
) {
  const shared = {
    name: displayName,
    pageUrl: space.pageUrl,
    slug: space.slug,
    description: space.description,
    tagline: space.tagline,
    logo: space.logo,
    phone: space.phone,
    city: space.city,
    area: space.area,
    address: space.address,
    country: space.country,
    latitude: space.latitude,
    longitude: space.longitude,
    socialLinks: space.socialLinks,
    services: space.services,
    openingHours: space.workingHours,
  };

  const sameAs = sanitizePublicSocialLinks(space.socialLinks);
  const schema = buildClinicSchema({
    ...shared,
    socialLinks: space.socialLinks,
    services: space.services,
    openingHours: space.workingHours,
  });

  if (sameAs.length > 0) {
    schema.sameAs = sameAs;
  }

  if (space.activityType === 'dental_lab') {
    schema['@type'] = 'MedicalBusiness';
  }

  // PHASE 2 — AggregateRating + review nodes (null below the ≥5 threshold).
  if (reviews) {
    const reviewsLd = buildClinicReviewsJsonLd({
      clinic: { name: displayName, url: space.pageUrl },
      stats: reviews.stats,
      items: reviews.items,
    });
    if (reviewsLd) Object.assign(schema, reviewsLd);
  }

  const faqSchema = buildFaqJsonLd({
    name: displayName,
    pageUrl: space.pageUrl,
    bookingUrl: new URL(space.bookingUrl, space.pageUrl).toString(),
    workingHours: space.workingHours,
    services: [
      ...space.services,
      ...space.imagingServices,
      ...space.labServices,
    ],
    city: space.city,
    area: space.area,
    address: space.address,
    insurance: space.insurance,
    faq: space.faq,
  });
  const clinicNode = { ...schema };
  delete clinicNode['@context'];
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [clinicNode, faqSchema],
  }).replace(/</g, '\\u003c');
}

export default async function ActivitySpacePage({ params }: ActivitySpacePageProps) {
  const space = await loadSpace(params.slug);
  if (!space) {
    notFound();
  }
  const locale = 'ar';
  const displayName = getPublicClinicName(space);
  const servicesTable =
    space.activityType === 'imaging_center' ? 'imaging_services' :
    space.activityType === 'dental_lab' ? 'lab_services' :
    'clinic_services';

  const [reviews, servicesResult, subscriptionAccess] = await Promise.all([
    loadReviews(space.clinicId),
    supabaseAdmin
      .from(servicesTable)
      .select('id, name, price, price_min, price_max, duration_minutes, description')
      .eq('clinic_id', space.clinicId)
      .eq('active', true)
      .order('name', { ascending: true })
      .limit(6),
    getClinicSubscriptionAccess(space.clinicId),
  ]);
  const { data: services, error: servicesError } = servicesResult;
  if (servicesError) {
    logEvent('public_clinic_services_load_failed', {
      clinic_id: space.clinicId,
      activity_type: space.activityType,
      table: servicesTable,
      error: servicesError.message,
    }, 'error');
    throw new Error('PUBLIC_CLINIC_SERVICES_LOAD_FAILED');
  }
  const publicSpace = { ...space, subscriptionExpired: subscriptionAccess.expired };
  const faqItems = buildClinicFaqItems({
    name: displayName,
    pageUrl: space.pageUrl,
    bookingUrl: new URL(space.bookingUrl, space.pageUrl).toString(),
    workingHours: space.workingHours,
    services: [...space.services, ...space.imagingServices, ...space.labServices],
    city: space.city,
    area: space.area,
    address: space.address,
    insurance: space.insurance,
    faq: space.faq,
  });
  const visibleFaqItems = faqItems;

  const jsonLd = buildSpaceJsonLd(space, reviews, displayName);
  const schemaScript = (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLd }}
    />
  );
  const currency = currencyForCountry(space.country);
  const servicesCard = (
    <PublicServicesCard
      sectionKey="clinic_services"
      clinicId={space.clinicId}
      services={services ?? []}
      activityType={space.activityType}
      currency={currency}
    />
  );
  // PHASE 2 — patient reviews block under the space (all activity types).
  // Phase 3b — viewAllHref links to /{slug}/reviews when total > 5.
  const reviewsSection = (
    <ReviewsSection
      clinicName={displayName}
      clinicSlug={params.slug}
      showReviewerCategory={space.activityType === 'imaging_center'}
      googleReviewUrl={shouldShowGoogleReviewButton(space.activityType, space.googleReviewEnabled, space.googleReviewUrl)
        ? space.googleReviewUrl
        : null}
      googleReviewLabel={space.googleReviewLabel}
      stats={reviews.stats}
      items={reviews.items}
      viewAllHref={`/${params.slug}/reviews`}
    />
  );
  const faqSection = (
    <section id="faq" dir={locale === 'ar' ? 'rtl' : 'ltr'} className="mx-auto my-8 w-full max-w-5xl px-4 sm:px-6">
      <h2 className="mb-4 text-2xl font-bold text-slate-900">الأسئلة الشائعة — {displayName}</h2>
      <div className="space-y-3">
        {visibleFaqItems.map((item) => (
          <details key={item.question} className="rounded-xl border border-slate-200 bg-white p-4">
            <summary className="cursor-pointer font-semibold text-slate-900">{item.question}</summary>
            <p className="mt-3 whitespace-pre-line leading-7 text-slate-700">{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
  // PWA — every activity space renders the same self-hiding install banner.
  switch (space.activityType) {
    case 'imaging_center':
      return (
        <>
          {schemaScript}
          <ImagingPublicSpace space={publicSpace} servicesCard={servicesCard} />
          {reviewsSection}
          {faqSection}
          <InstallPWA variant="floating" appName={displayName} />
        </>
      );
    case 'dental_lab':
      return (
        <>
          {schemaScript}
          <DentalLabPublicSpace space={publicSpace} servicesCard={servicesCard} />
          {reviewsSection}
          {faqSection}
          <InstallPWA variant="floating" appName={displayName} />
        </>
      );
    default:
      return (
        <>
          {schemaScript}
          <ClinicPublicSpace space={publicSpace} servicesCard={servicesCard} />
          {reviewsSection}
          {faqSection}
          <InstallPWA variant="floating" appName={displayName} />
        </>
      );
  }
}
