import { supabaseAdmin } from '@/lib/supabase/admin';
import { localStorageImageUrl } from '@/lib/media/localStorageImages';
import { resolvePublicClinic } from '@/lib/services/clinics';
import { getPublicClinicProfile, legacyClinicUrl } from '@/lib/services/clinicPublicProfile';
import {
  normalizePublicSectionOrder,
  readPublicProfile,
  type PublicThemeSettings,
} from '@/lib/services/clinicPublicConfig';
import { resolveGoogleReviewSettings } from '@/lib/services/googleReviewSettings';
import { normalizeActivityType, resolveEnabledActivities, type ActivityType } from '@/lib/services/activityTypes';
import { clinicSpaceUrl } from '@/lib/vercel/domains';
import {
  resolveTenantPublicUrl,
  resolveTenantPublicUrls,
  tenantSpaceFallbackUrl,
} from '@/lib/vercel/tenantLinks';
import { normalizeSocialShareSettings, type SocialShareSettings } from '@/lib/services/socialShareSettings';

/**
 * Digital Healthcare Space — activity public-space resolver (Phase C/E).
 *
 * THE single resolution path for a tenant's public digital space:
 *
 *   /{slug}  →  resolvePublicClinic({slug})  →  activity_type  →
 *              activity-specific public surface (Clinic / Imaging / Lab)
 *
 * Shared tenant identity (clinics table) stays the single source of truth;
 * activity-specific domain data (imaging_services / lab_services) is read as
 * additive, tenant-scoped surfaces — never forced into clinic tables.
 *
 * Legacy `/c/{slug}` keeps working and canonicals to `/{slug}`.
 */

export type ActivityDomainService = {
  name: string;
  description: string | null;
  duration_minutes: number | null;
  turnaround_hours: number | null;
  modality: string | null;
  price: number | null;
  pricing_mode: string | null;
  price_min: number | null;
  price_max: number | null;
  price_note: string | null;
  requires_provider: boolean;
  preparation_instructions: string | null;
  report_policy: string | null;
  delivery_methods: string[];
};

export type ActivityPublicSpace = {
  slug: string;
  clinicId: string;
  activityType: ActivityType;
  enabledActivities: ActivityType[];
  name: string;
  logo: string | null;
  logoSourceUrl: string | null;
  description: string | null;
  /** Owner-managed short hero line (public_profile.tagline). */
  tagline: string | null;
  /** Owner-managed long about text (public_profile.about). */
  about: string | null;
  /** Owner-managed hero/cover image URL (public_profile.cover_url). */
  coverUrl: string | null;
  /** Owner-managed social links (public_profile.social_links). */
  socialLinks: { facebook?: string; instagram?: string; whatsapp?: string; website?: string; email?: string };
  socialShare: Pick<SocialShareSettings, 'order' | 'enabled'>;
  /** Owner section visibility toggles (public_profile.sections). */
  sections: Record<string, boolean | undefined>;
  /** Owner-defined sequence from clinics.settings.public_profile.sections_order. */
  sectionOrder: string[];
  /** Bounded display controls (public_profile.display) — activity-agnostic,
   *  renderer maps enums to approved Tailwind classes (no raw CSS passthrough).
   *  Kept in lockstep with PublicDisplaySettings (clinicPublicConfig.ts). */
  display: {
    body_text: 'small' | 'medium' | 'large';
    heading: 'small' | 'medium' | 'large';
    section_title: 'small' | 'medium' | 'large';
    image_size: 'small' | 'medium' | 'large';
    video_size: 'small' | 'medium' | 'large';
    gallery_spacing: 'compact' | 'normal' | 'roomy';
    /** Cover image polish: blur px (0–20), focus point, vertical offset %. */
    cover_blur: number;
    cover_position: 'center' | 'top' | 'bottom' | 'left' | 'right';
    cover_offset_y: number;
    /** Cover band height px (200–800) + fit mode. */
    cover_height: number;
    cover_fit: 'cover' | 'contain';
    /** News ticker sizing. */
    news_height: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
    news_font: 'sm' | 'base' | 'lg' | 'xl' | '2xl';
  };
  /** Enabled owner-uploaded public gallery items (clinic_public_media). */
  media: {
    id: string;
    media_type: 'image' | 'video';
    public_url: string;
    cover_url: string | null;
    title: string | null;
    caption: string | null;
    alt_text: string | null;
    category: 'clinic' | 'team' | 'equipment' | 'cases' | 'other';
  }[];
  /** Phase 4 — enabled before/after cases (patient consent enforced at creation). */
  beforeAfter: { id: string; title: string; description: string | null; before_url: string; after_url: string }[];
  /** Phase 5 — enabled verifiable achievement badges (text/URL only — no raw HTML). */
  badges: { id: string; type: string; title: string; issuer: string | null; year: number | null; icon_url: string | null; verify_url: string | null }[];
  /** PHASE L — bounded theme (hex colors/enums; renderer maps to safe classes). */
  theme: PublicThemeSettings;
  /** PHASE L — owner-managed public content (enabled rows only). */
  achievements: { id: string; title: string; value: string; icon: string | null; background_color: string; font_size: string }[];
  testimonials: { id: string; patient_name: string; content: string; rating: number; image_url: string | null }[];
  articles: { id: string; title: string; category: string | null; content: string | null; image_url: string | null; published_at: string | null }[];
  news: { id: string; text: string; link: string | null; speed: string; background_color: string; text_color: string }[];
  city: string | null;
  area: string | null;
  address: string | null;
  country: string | null;
  /** Clinic map coordinates — surfaced from PublicClinicProfile for the map section. */
  latitude: number | null;
  longitude: number | null;
  google_maps_url: string | null;
  googleReviewUrl: string | null;
  googleReviewEnabled: boolean;
  googleReviewLabel: string;
  phone: string | null;
  faq: { question: string; answer: string }[];
  insurance: string | null;
  bookingUrl: string;
  chatUrl: string;
  pageUrl: string;
  legacyPageUrl: string;
  /** Shared clinic-scoped catalog (graceful: empty for imaging/lab without one). */
  services: { name: string; description: string | null; duration_minutes: number | null; price: number | null }[];
  /** Public providers (name/title/specialty only). */
  providers: { name: string; title: string | null; specialty: string | null }[];
  /** Active announcements/offers (clinic_ads, date-windowed). */
  ads: { title: string; description: string | null; image_url: string | null; cta_text: string; cta_link: string | null }[];
  /** Opaque stable public id — QR target /q/{public_id} survives slug changes. */
  publicId: string | null;
  workingHours: { weekday: number; start_time: string; end_time: string }[];
  /** Imaging-specific domain catalog (additive, tenant-scoped). */
  imagingServices: ActivityDomainService[];
  /** Dental-lab-specific domain catalog (additive, tenant-scoped). */
  labServices: ActivityDomainService[];
};

/**
 * Canonical absolute URL of a tenant's public space — the tenant's OWN
 * subdomain (`https://hala-clinic.dentairec.com`).
 *
 * The legacy apex path (`https://www.dentairec.com/hala-clinic`) still resolves
 * but 301-redirects here, so canonical tags, JSON-LD `url`, sitemap entries and
 * share links must all advertise the subdomain form. Single-sourced through
 * `clinicSpaceUrl` so no surface can drift.
 *
 * NOTE: this is the canonical SHAPE. Surfaces that must be fetchable TODAY
 * (canonical tags, QR redirects, sitemap, patient links) resolve through
 * `resolveTenantPublicUrl` instead — it falls back to `/c/{slug}` while the
 * host is still unregistered on the Vercel project (P1).
 */
export function activitySpaceUrl(slug: string): string {
  return clinicSpaceUrl(slug);
}

/** Resolves only the authoritative activity type for a tenant slug. */
export async function getTenantActivityType(slug: string): Promise<ActivityType | null> {
  const clinic = await resolvePublicClinic({ slug });
  if (!clinic) return null;
  const { data } = await supabaseAdmin
    .from('clinics')
    .select('activity_type')
    .eq('id', clinic.id)
    .is('deleted_at', null)
    .maybeSingle();
  return normalizeActivityType(data?.activity_type ?? 'clinic');
}

async function readDomainCatalog(
  clinicId: string,
  table: 'imaging_services' | 'lab_services'
): Promise<ActivityDomainService[]> {
  const { data, error } = await supabaseAdmin
    .from(table)
    .select('name, description, duration_minutes, turnaround_hours, modality, price, pricing_mode, price_min, price_max, price_note, requires_provider, preparation_instructions, report_policy, delivery_methods')
    .eq('clinic_id', clinicId)
    .eq('active', true)
    .is('deleted_at', null)
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((s) => ({
    name: s.name,
    description: s.description ?? null,
    duration_minutes: s.duration_minutes ?? null,
    turnaround_hours: s.turnaround_hours ?? null,
    modality: s.modality ?? null,
    price: s.price ?? null,
    pricing_mode: s.pricing_mode ?? null,
    price_min: s.price_min != null ? Number(s.price_min) : null,
    price_max: s.price_max != null ? Number(s.price_max) : null,
    price_note: s.price_note ?? null,
    requires_provider: s.requires_provider !== false,
    preparation_instructions: s.preparation_instructions ?? null,
    report_policy: s.report_policy ?? null,
    delivery_methods: Array.isArray(s.delivery_methods) ? (s.delivery_methods as string[]) : [],
  }));
}

/**
 * Resolves the full activity public space for a tenant slug.
 * Returns null when the tenant does not exist / is soft-deleted.
 * Shares the deny-by-default clinic public projection; domain catalogs are
 * additive and tenant-scoped. No private provider/patient data ever exposed.
 */
export async function getActivityPublicSpace(slug: string): Promise<ActivityPublicSpace | null> {
  const clinic = await resolvePublicClinic({ slug });
  if (!clinic) return null;

  const [profile, activityRow] = await Promise.all([
    getPublicClinicProfile({ slug }, clinic),
    supabaseAdmin
      .from('clinics')
      .select('activity_type, enabled_activities, settings')
      .eq('id', clinic.id)
      .is('deleted_at', null)
      .maybeSingle(),
  ]);
  if (!profile) return null;

  const activityType = normalizeActivityType(activityRow.data?.activity_type ?? 'clinic');
  const enabledActivities = resolveEnabledActivities(activityRow.data?.enabled_activities, activityType);
  const publicProfile = readPublicProfile(activityRow.data?.settings, activityType);
  const googleReviewSettings = resolveGoogleReviewSettings(activityRow.data?.settings, activityType, slug);
  const settings = activityRow.data?.settings as { public_profile?: { sections_order?: unknown; social_share?: unknown } | null } | null;
  const savedOrder = settings?.public_profile?.sections_order;
  const sectionOrder = publicProfile.sections_order ?? normalizePublicSectionOrder(savedOrder);

  const domainCatalogPromises = [
    enabledActivities.includes('imaging_center')
      ? readDomainCatalog(clinic.id, 'imaging_services')
      : Promise.resolve([] as ActivityDomainService[]),
    enabledActivities.includes('dental_lab')
      ? readDomainCatalog(clinic.id, 'lab_services')
      : Promise.resolve([] as ActivityDomainService[]),
  ];
  // The public content tables are independent once the tenant id is known.
  // Resolve them together so one slow table no longer holds up every later read.
  const [[imagingCatalog, labCatalog], mediaResult, contentResults, beforeAfterResult, badgesResult] = await Promise.all([
    Promise.all(domainCatalogPromises),
    supabaseAdmin
      .from('clinic_public_media')
      .select('id, media_type, public_url, cover_url, title, caption, alt_text, category')
      .eq('clinic_id', clinic.id)
      .eq('enabled', true)
      .order('display_order', { ascending: true })
      .limit(24),
    Promise.all([
      supabaseAdmin.from('clinic_achievements').select('id, title, value, icon, background_color, font_size')
        .eq('clinic_id', clinic.id).eq('enabled', true).order('display_order', { ascending: true }).limit(25),
      supabaseAdmin.from('clinic_testimonials').select('id, patient_name, content, rating, image_url')
        .eq('clinic_id', clinic.id).eq('enabled', true).order('display_order', { ascending: true }).limit(25),
      supabaseAdmin.from('clinic_articles').select('id, title, category, content, image_url, published_at')
        .eq('clinic_id', clinic.id).eq('enabled', true).order('display_order', { ascending: true }).limit(12),
      supabaseAdmin.from('clinic_news_ticker').select('id, text, link, speed, background_color, text_color')
        .eq('clinic_id', clinic.id).eq('enabled', true).order('priority', { ascending: true }).limit(20),
    ]),
    supabaseAdmin
      .from('clinic_before_after')
      .select('id, title, description, before_url, after_url')
      .eq('clinic_id', clinic.id)
      .eq('enabled', true)
      .order('display_order', { ascending: true })
      .limit(12),
    supabaseAdmin
      .from('clinic_badges')
      .select('id, type, title, issuer, year, icon_url, verify_url')
      .eq('clinic_id', clinic.id)
      .eq('enabled', true)
      .order('display_order', { ascending: true })
      .limit(24),
  ]);
  const imagingServices = imagingCatalog;
  const labServices = labCatalog;

  // Owner-managed public gallery — enabled rows only (presentation-only).
  const { data: mediaRows } = mediaResult;
  const media = (mediaRows ?? []).map((m) => ({
    id: m.id,
    media_type: m.media_type as 'image' | 'video',
    public_url: localStorageImageUrl(m.public_url) ?? m.public_url,
    cover_url: m.cover_url ? localStorageImageUrl(m.cover_url) ?? m.cover_url : null,
    title: m.title ?? null,
    caption: m.caption ?? null,
    alt_text: m.alt_text ?? null,
    category: (m.category ?? 'other') as 'clinic' | 'team' | 'equipment' | 'cases' | 'other',
  }));

  // PHASE L — owner-managed public content (enabled rows only, ordered).)
  const [{ data: achievementRows }, { data: testimonialRows }, { data: articleRows }, { data: newsRows }] = contentResults;
  const achievements = (achievementRows ?? []).map((a) => ({
    id: a.id,
    title: a.title,
    value: a.value ?? '',
    icon: a.icon ?? null,
    background_color: a.background_color ?? '#0e7490',
    font_size: a.font_size ?? 'medium',
  }));
  const testimonials = (testimonialRows ?? []).map((t) => ({
    id: t.id,
    patient_name: t.patient_name,
    content: t.content,
    rating: t.rating != null ? Number(t.rating) : 5,
    image_url: t.image_url ?? null,
  }));
  const articles = (articleRows ?? []).map((art) => ({
    id: art.id,
    title: art.title,
    category: art.category ?? null,
    content: art.content ?? null,
    image_url: art.image_url ?? null,
    published_at: art.published_at ?? null,
  }));
  const news = (newsRows ?? []).map((n) => ({
    id: n.id,
    text: n.text,
    link: n.link ?? null,
    speed: n.speed ?? 'medium',
    background_color: n.background_color ?? '#0e7490',
    text_color: n.text_color ?? '#ffffff',
  }));

  // Phase 4 — enabled before/after cases (patient consent enforced at creation).
  const { data: baRows } = beforeAfterResult;
  const beforeAfter = (baRows ?? []).map((c) => ({
    id: c.id,
    title: c.title,
    description: c.description ?? null,
    before_url: c.before_url,
    after_url: c.after_url,
  }));

  // Phase 5 — enabled verifiable achievement badges (text/URL rendering only).
  const { data: badgeRows } = badgesResult;
  const badges = (badgeRows ?? []).map((b) => ({
    id: b.id,
    type: b.type,
    title: b.title,
    issuer: b.issuer ?? null,
    year: b.year ?? null,
    icon_url: b.icon_url ?? null,
    verify_url: b.verify_url ?? null,
  }));

  return {
    slug: profile.slug,
    clinicId: clinic.id,
    activityType,
    enabledActivities,
    name: profile.name,
    logo: profile.logo,
    logoSourceUrl: profile.logoSourceUrl,
    description: profile.description,
    tagline: profile.tagline ?? null,
    about: profile.about ?? null,
    coverUrl: profile.cover_url ?? null,
    socialLinks: profile.social_links ?? {},
    socialShare: normalizeSocialShareSettings(settings?.public_profile?.social_share),
    sections: profile.sections ?? {},
    sectionOrder,
    city: profile.city,
    area: profile.area,
    address: profile.address,
    country: profile.country,
    latitude: profile.latitude ?? null,
    longitude: profile.longitude ?? null,
    google_maps_url: profile.google_maps_url ?? null,
    googleReviewUrl: googleReviewSettings.google_review_url ?? null,
    googleReviewEnabled: googleReviewSettings.google_review_enabled,
    googleReviewLabel: googleReviewSettings.google_review_label,
    phone: profile.phone,
    faq: profile.faq,
    insurance: profile.insurance,
    bookingUrl: profile.bookingUrl,
    chatUrl: profile.chatUrl,
    pageUrl: profile.pageUrl,
    legacyPageUrl: legacyClinicUrl(profile.slug),
    services: profile.services,
    providers: profile.providers,
    ads: profile.ads,
    publicId: profile.public_id,
    workingHours: profile.workingHours,
    imagingServices,
    labServices,
    display: profile.display,
    theme: profile.theme,
    media,
    beforeAfter,
    badges,
    achievements,
    testimonials,
    articles,
    news,
  };
}

// ---------------------------------------------------------------------------
// Discovery / SEO — activity-space entries (Phase C generalization).
// Public visibility is controlled by the owner's explicit discovery opt-in;
// paid feature eligibility is enforced separately by booking/chat APIs.
// entity_kind evolves beyond 'doctor' to the three official activity domains.
// ---------------------------------------------------------------------------

export type ActivitySpaceSeoEntry = {
  kind: ActivityType;
  slug: string;
  name: string;
  city: string | null;
  area: string | null;
  articles?: { id: string; title: string; content: string | null; published_at: string | null }[];
};

type SpaceRow = {
  id: string;
  slug: string;
  name: string;
  activity_type: ActivityType;
  enabled_activities: unknown;
  city: string | null;
  area: string | null;
  settings: unknown;
};

function readDiscoveryFlag(settings: unknown): boolean {
  const s = (settings ?? {}) as { public_profile?: { discovery_enabled?: unknown } | null };
  return s.public_profile?.discovery_enabled === true;
}

/** Public spaces eligible for Discovery/sitemap (explicit owner opt-in). */
export async function getActivitySpaceEntries(
  options: { includeArticles?: boolean } = {},
): Promise<ActivitySpaceSeoEntry[]> {
  const { data, error } = await supabaseAdmin
    .from('clinics')
    .select('id, slug, name, activity_type, enabled_activities, city, area, settings')
    .is('deleted_at', null)
    .limit(400);
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as SpaceRow[];
  const eligibleRows = rows.filter((r) => readDiscoveryFlag(r.settings));
  const articlesByClinic = new Map<string, ActivitySpaceSeoEntry['articles']>();
  if (options.includeArticles && eligibleRows.length > 0) {
    const { data: articleRows, error: articlesError } = await supabaseAdmin
      .from('clinic_articles')
      .select('clinic_id, id, title, content, published_at')
      .in('clinic_id', eligibleRows.map((row) => row.id))
      .eq('enabled', true);
    if (articlesError) throw new Error(articlesError.message);
    for (const article of articleRows ?? []) {
      const current = articlesByClinic.get(article.clinic_id) ?? [];
      current.push({
        id: article.id,
        title: article.title,
        content: article.content,
        published_at: article.published_at,
      });
      articlesByClinic.set(article.clinic_id, current);
    }
  }

  return eligibleRows.flatMap((r) =>
    resolveEnabledActivities(r.enabled_activities, r.activity_type).map((kind) => ({
      kind,
      slug: r.slug,
      name: r.name,
      city: r.city ?? null,
      area: r.area ?? null,
      ...(options.includeArticles ? { articles: articlesByClinic.get(r.id) ?? [] } : {}),
    }))
  );
}

export type EligibleCenter = {
  id: string;
  name: string;
  slug: string;
  activityType: Extract<ActivityType, 'imaging_center' | 'dental_lab'>;
  city: string | null;
  area: string | null;
  address: string | null;
  phone: string | null;
  description: string | null;
  images: string[];
  pageUrl: string;
};

export type EligibleClinic = Omit<EligibleCenter, 'activityType'> & { activityType: 'clinic' };

type EligibleActivitySpaceRow = {
  id: string;
  name: string;
  slug: string;
  activity_type: ActivityType;
  enabled_activities: unknown;
  city: string | null;
  area: string | null;
  address_detail: string | null;
  phone: string | null;
  settings: unknown;
};

type PublicActivitySpaceMediaRow = {
  clinic_id: string;
  media_type: string;
  public_url: string;
};

async function getEligibleActivitySpaces<T extends ActivityType>(
  activityTypes: readonly T[],
): Promise<Array<Omit<EligibleCenter, 'activityType'> & { activityType: T }>> {
  const { data, error } = await supabaseAdmin
    .from('clinics')
    .select('id, name, slug, activity_type, enabled_activities, city, area, address_detail, phone, settings')
    .is('deleted_at', null)
    .limit(400);
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as EligibleActivitySpaceRow[];
  const spaces = rows.flatMap((row) => {
    const requestedActivity = activityTypes.find((activity) =>
      resolveEnabledActivities(row.enabled_activities, row.activity_type).includes(activity)
    );
    return requestedActivity && readDiscoveryFlag(row.settings)
      ? [{ ...row, selected_activity_type: requestedActivity }]
      : [];
  });
  if (spaces.length === 0) return [];

  const clinicIds = spaces.map((space) => space.id);
  const [mediaResult, pageUrls] = await Promise.all([
    supabaseAdmin
      .from('clinic_public_media')
      .select('clinic_id, media_type, public_url')
      .in('clinic_id', clinicIds)
      .eq('enabled', true)
      .eq('media_type', 'image')
      .order('display_order', { ascending: true })
      .limit(24 * spaces.length),
    resolveTenantPublicUrls(spaces.map((space) => space.slug)),
  ]);
  const { data: mediaData, error: mediaError } = mediaResult;
  if (mediaError) throw new Error(mediaError.message);

  const imagesByClinic = new Map<string, string[]>();
  for (const media of (mediaData ?? []) as PublicActivitySpaceMediaRow[]) {
    const images = imagesByClinic.get(media.clinic_id) ?? [];
    const imageUrl = localStorageImageUrl(media.public_url);
    if (imageUrl) images.push(imageUrl);
    imagesByClinic.set(media.clinic_id, images);
  }

  return spaces.map((space) => {
    const settings = (space.settings ?? {}) as {
      show_phone?: unknown;
      public_profile?: { show_phone?: unknown } | null;
    };
    const publicProfile = readPublicProfile(space.settings, space.activity_type);
    return {
      id: space.id,
      name: space.name,
      slug: space.slug,
      activityType: space.selected_activity_type,
      city: space.city ?? null,
      area: space.area ?? null,
      address: space.address_detail ?? null,
      phone:
        publicProfile.show_phone === true || settings.show_phone === true
          ? space.phone ?? null
          : null,
      description: publicProfile.description ?? publicProfile.about ?? null,
      images: imagesByClinic.get(space.id) ?? [],
      pageUrl: pageUrls.get(space.slug) ?? tenantSpaceFallbackUrl(space.slug),
    } as Omit<EligibleCenter, 'activityType'> & { activityType: T };
  });
}

/** Centers eligible for the public directory, with only public-profile fields. */
export async function getEligibleCenters(): Promise<EligibleCenter[]> {
  return getEligibleActivitySpaces(['imaging_center', 'dental_lab']);
}

/** Clinics eligible for public discovery, independent of paid feature access. */
export async function getEligibleClinics(): Promise<EligibleClinic[]> {
  return getEligibleActivitySpaces(['clinic']);
}
