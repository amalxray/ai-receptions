/**
 * CLINIC PUBLIC PAGE OWNER EXPERIENCE — public page configuration service.
 *
 * The owner manages their clinic's public page WITHOUT a new table: page
 * settings live in `clinics.settings.public_profile`, while print options live
 * in `clinics.settings.print_config` (JSONB; no migration). Public visibility
 * is STRICTLY SEPARATE from booking eligibility:
 * hiding a service/provider on the public page never removes its
 * clinic_services / provider_services rows or its booking logic.
 *
 * Default ready-made templates are per-activity so a new subscriber gets a
 * sensible, honest page even before customizing anything.
 *
 * Tenant isolation: every read/write is keyed by clinicId resolved server-side
 * by the caller AFTER authorizeClinicRequest. Never trusted from client input.
 */
import { supabaseAdmin } from '@/lib/supabase/admin';
import { revalidatePath } from 'next/cache';
import { logEvent } from '@/lib/server/logging';
import { normalizeActivityType, type ActivityType } from '@/lib/services/activityTypes';
import { DEFAULT_GOOGLE_REVIEW_LABEL, resolveGoogleReviewSettings, supportsGoogleReviewSettings } from '@/lib/services/googleReviewSettings';
import type { ClinicTenantProvisioning } from '@/lib/services/clinicProvisioning';
import { isSubdomainIn, readVercelProjectDomainNames } from '@/lib/vercel/subdomainReadiness';
import { tenantPublicUrl } from '@/lib/vercel/tenantLinks';
import {
  isClinicPrintConfig,
  readClinicPrintConfig,
  type ClinicPrintConfig,
} from '@/lib/services/clinicPrintConfig';
import {
  DEFAULT_SOCIAL_SHARE_SETTINGS,
  normalizeSocialShareSettings,
  type SocialShareSettingsPatch,
} from '@/lib/services/socialShareSettings';
export type PublicSectionKey =
  | 'hero'
  | 'about'
  | 'services'
  | 'clinic_services'
  | 'providers'
  | 'hours'
  | 'offers'
  | 'gallery'
  | 'beforeAfter'
  | 'badges'
  | 'contact'
  | 'bookingCta'
  | 'aiCta'
  | 'qrShare'
  | 'achievements'
  | 'testimonials'
  | 'articles'
  | 'news';

export const PUBLIC_SECTION_ORDER_KEYS = [
  'hero', 'socialShare', 'about', 'services', 'clinic_services', 'providers', 'hours', 'offers', 'gallery',
  'beforeAfter', 'badges', 'contact', 'bookingCta', 'aiCta', 'qrShare',
  'achievements', 'testimonials', 'articles', 'news',
] as const;
export type PublicSectionOrderKey = (typeof PUBLIC_SECTION_ORDER_KEYS)[number];

export const DEFAULT_PUBLIC_SECTION_ORDER: PublicSectionOrderKey[] = [
  'services', 'clinic_services', 'hero', 'socialShare', 'gallery', 'beforeAfter', 'achievements', 'badges', 'about',
  'offers', 'providers', 'hours', 'contact', 'bookingCta',
  'testimonials', 'articles', 'qrShare', 'news', 'aiCta',
];

export function normalizePublicSectionOrder(value: unknown): PublicSectionOrderKey[] {
  const storedOrder = Array.isArray(value)
    ? value.filter((key): key is PublicSectionOrderKey =>
        typeof key === 'string' && PUBLIC_SECTION_ORDER_KEYS.includes(key as PublicSectionOrderKey)
      )
    : [];
  const order: PublicSectionOrderKey[] = [];
  for (const key of storedOrder) {
    if (!order.includes(key)) order.push(key);
  }
  for (const key of DEFAULT_PUBLIC_SECTION_ORDER) {
    if (order.includes(key)) continue;
    if (key === 'socialShare') {
      const heroIndex = order.indexOf('hero');
      order.splice(heroIndex >= 0 ? heroIndex + 1 : order.length, 0, key);
    } else {
      order.push(key);
    }
  }
  return order;
}

export type SocialLinks = {
  facebook?: string;
  instagram?: string;
  whatsapp?: string;
  website?: string;
  email?: string;
};

export type { SocialShareSettings } from '@/lib/services/socialShareSettings';

/**
 * Display controls — BOUNDED enum values only. The dashboard never stores raw
 * CSS; the renderer maps these to approved Tailwind classes, so there is no
 * CSS-injection surface. `media` sizes govern the public gallery.
 */
export type DisplaySize = 'small' | 'medium' | 'large';
export type DisplaySpacing = 'compact' | 'normal' | 'roomy';
/** Cover image focus point (object-position x). */
export type CoverPosition = 'center' | 'top' | 'bottom' | 'left' | 'right';
/** News ticker bar height (renderer maps to h-8..h-24). */
export type NewsTickerHeight = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
/** News ticker font scale (renderer maps to text-sm..text-2xl). */
export type NewsTickerFont = 'sm' | 'base' | 'lg' | 'xl' | '2xl';

export type PublicDisplaySettings = {
  body_text: DisplaySize;
  heading: DisplaySize;
  section_title: DisplaySize;
  image_size: DisplaySize;
  video_size: DisplaySize;
  gallery_spacing: DisplaySpacing;
  /** Cover image polish: blur px (0–20, 0 = sharp), focus point, vertical offset %. */
  cover_blur: number;
  cover_position: CoverPosition;
  cover_offset_y: number;
  /** Cover band height px (200–800) + fit (cover crop vs contain full view). */
  cover_height: number;
  cover_fit: 'cover' | 'contain';
  /** News ticker sizing: bar height + font scale (bigger defaults — owner fix). */
  news_height: NewsTickerHeight;
  news_font: NewsTickerFont;
};

export const DEFAULT_DISPLAY: PublicDisplaySettings = {
  body_text: 'medium',
  heading: 'medium',
  section_title: 'medium',
  image_size: 'medium',
  video_size: 'medium',
  gallery_spacing: 'normal',
  cover_blur: 0,
  cover_position: 'center',
  cover_offset_y: 50,
  cover_height: 384,
  cover_fit: 'cover',
  news_height: 'md',
  news_font: 'base',
};

/** Empty allowed-list marks integer-bounded keys (see DISPLAY_INT_BOUNDS). */
const DISPLAY_ALLOWED: Record<keyof PublicDisplaySettings, readonly string[]> = {
  body_text: ['small', 'medium', 'large'],
  heading: ['small', 'medium', 'large'],
  section_title: ['small', 'medium', 'large'],
  image_size: ['small', 'medium', 'large'],
  video_size: ['small', 'medium', 'large'],
  gallery_spacing: ['compact', 'normal', 'roomy'],
  cover_position: ['center', 'top', 'bottom', 'left', 'right'],
  cover_fit: ['cover', 'contain'],
  news_height: ['xs', 'sm', 'md', 'lg', 'xl'],
  news_font: ['sm', 'base', 'lg', 'xl', '2xl'],
  cover_blur: [],
  cover_offset_y: [],
  cover_height: [],
};

/** Bounded integers: [min, max] inclusive — no raw px beyond these. */
const DISPLAY_INT_BOUNDS: Partial<Record<keyof PublicDisplaySettings, readonly [number, number]>> = {
  cover_blur: [0, 20],
  cover_offset_y: [0, 100],
  cover_height: [200, 800],
};

/** Validate a display patch: unknown keys and out-of-range values are rejected (never coerced). */
export function validateDisplayPatch(input: unknown): { ok: true; value: Partial<PublicDisplaySettings> } | { ok: false; message: string } {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, message: 'display must be an object' };
  }
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!(k in DISPLAY_ALLOWED)) return { ok: false, message: `unknown display key: ${k}` };
    const bounds = DISPLAY_INT_BOUNDS[k as keyof PublicDisplaySettings];
    if (bounds) {
      const [min, max] = bounds;
      if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
        return { ok: false, message: `display.${k} must be an integer between ${min} and ${max}` };
      }
      out[k] = v;
      continue;
    }
    const allowed = DISPLAY_ALLOWED[k as keyof PublicDisplaySettings];
    if (typeof v !== 'string' || !allowed.includes(v)) {
      return { ok: false, message: `invalid value for display.${k}` };
    }
    out[k] = v;
  }
  return { ok: true, value: out as Partial<PublicDisplaySettings> };
}

/** Read stored display settings, falling back to safe defaults for anything missing/invalid. */
export function readDisplaySettings(settings: unknown): PublicDisplaySettings {
  const raw = (settings ?? {}) as { public_profile?: { display?: Record<string, unknown> } | null };
  const d = (raw.public_profile?.display ?? {}) as Record<string, unknown>;
  const out = { ...DEFAULT_DISPLAY };
  for (const k of Object.keys(DISPLAY_ALLOWED) as (keyof PublicDisplaySettings)[]) {
    const v = d[k];
    const bounds = DISPLAY_INT_BOUNDS[k];
    if (bounds) {
      const [min, max] = bounds;
      if (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max) {
        (out as unknown as Record<string, number>)[k] = v;
      }
      continue;
    }
    if (typeof v === 'string' && DISPLAY_ALLOWED[k].includes(v)) {
      (out as unknown as Record<string, string>)[k] = v;
    }
  }
  return out;
}

/**
 * PHASE L — Bounded public-page theme. Colors are strictly-validated hex
 * strings (React inline styles only — never injected as raw CSS), and
 * shape/size/shadow/zoom map to approved renderer classes. Every value is an
 * enum-safe binding so there is no CSS-injection surface.
 */
export type ButtonShape = 'pill' | 'rounded' | 'squared';
export type PublicThemeSettings = {
  primary_color: string;
  background_color: string;
  text_color: string;
  button_hover_color?: string;
  link_color?: string;
  button_shape: ButtonShape;
  button_size: 'small' | 'medium' | 'large';
  button_shadow: boolean;
  button_zoom: boolean;
};

export const DEFAULT_THEME: PublicThemeSettings = {
  primary_color: '#0e7490',
  background_color: '#f6f8ff',
  text_color: '#0f172a',
  button_hover_color: '#0c8197',
  link_color: '#0f766e',
  button_shape: 'pill',
  button_size: 'medium',
  button_shadow: true,
  button_zoom: true,
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const BUTTON_SHAPES: readonly string[] = ['pill', 'rounded', 'squared'];
const BUTTON_SIZES: readonly string[] = ['small', 'medium', 'large'];

/** Validate a hex color value (bounded — no free-form CSS). */
export function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && HEX_RE.test(v);
}

/** Validate a theme patch: unknown keys/values are rejected, never coerced. */
export function validateThemePatch(
  input: unknown
): { ok: true; value: Partial<PublicThemeSettings> } | { ok: false; message: string } {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, message: 'theme must be an object' };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    switch (k) {
      case 'primary_color':
      case 'background_color':
      case 'text_color':
      case 'button_hover_color':
      case 'link_color':
        if (!isHexColor(v)) return { ok: false, message: `theme.${k} must be a #rrggbb hex color` };
        out[k] = v;
        break;
      case 'button_shape':
        if (typeof v !== 'string' || !BUTTON_SHAPES.includes(v)) return { ok: false, message: 'theme.button_shape must be one of pill|rounded|squared' };
        out[k] = v;
        break;
      case 'button_size':
        if (typeof v !== 'string' || !BUTTON_SIZES.includes(v)) return { ok: false, message: 'theme.button_size must be one of small|medium|large' };
        out[k] = v;
        break;
      case 'button_shadow':
      case 'button_zoom':
        if (typeof v !== 'boolean') return { ok: false, message: `theme.${k} must be a boolean` };
        out[k] = v;
        break;
      default:
        return { ok: false, message: `unknown theme key: ${k}` };
    }
  }
  return { ok: true, value: out as Partial<PublicThemeSettings> };
}

/** Read stored theme with safe defaults for anything missing/invalid. */
export function readTheme(settings: unknown): PublicThemeSettings {
  const raw = (settings ?? {}) as { public_profile?: { theme?: Record<string, unknown> } | null };
  const t = raw.public_profile?.theme ?? {};
  const out = { ...DEFAULT_THEME };
  for (const [k, v] of Object.entries(t)) {
    switch (k) {
      case 'primary_color':
      case 'background_color':
      case 'text_color':
      case 'button_hover_color':
      case 'link_color':
        if (isHexColor(v)) out[k] = v;
        break;
      case 'button_shape':
        if (typeof v === 'string' && BUTTON_SHAPES.includes(v)) out.button_shape = v as ButtonShape;
        break;
      case 'button_size':
        if (typeof v === 'string' && BUTTON_SIZES.includes(v)) out.button_size = v as PublicThemeSettings['button_size'];
        break;
      case 'button_shadow':
      case 'button_zoom':
        if (typeof v === 'boolean') out[k] = v;
        break;
    }
  }
  return out;
}

export type PublicProfileSettings = {
  description?: string;
  tagline?: string;
  about?: string;
  cover_url?: string;
  logo?: string;
  faq?: Array<{ question: string; answer: string }>;
  insurance?: string;
  show_phone?: boolean;
  show_prices?: boolean;
  google_review_url?: string;
  google_review_enabled?: boolean;
  google_review_label?: string;
  social_links?: SocialLinks;
  social_share?: SocialShareSettingsPatch;
  show_providers?: boolean;
  sections?: Partial<Record<PublicSectionKey, boolean>>;
  sections_order?: PublicSectionOrderKey[];
  hidden_services?: string[];
  hidden_providers?: string[];
  display?: Partial<PublicDisplaySettings>;
  theme?: Partial<PublicThemeSettings>;
  discovery_enabled?: boolean;
};

export type PublicPageConfig = PublicProfileSettings & {
  print_config: ClinicPrintConfig;
  slug: string;
  public_id: string | null;
  email?: string | null;
  /** Relative legacy path (`/{slug}`) — kept for callers that build their own origin. */
  pageUrl: string;
  /**
   * Public URL the owner must show, link and copy — READINESS-RESOLVED (P1):
   * the tenant's own subdomain (`https://{slug}.dentairec.com`) once that host is
   * registered on the Vercel project, otherwise the reachable compatibility page
   * `/c/{slug}`. Handing a clinic a URL whose host cannot complete a TLS
   * handshake (provisioning is best-effort) published a dead link.
   */
  canonicalUrl: string;
  /** Is the tenant host registered on the Vercel project (authoritative)? */
  subdomainReady: boolean;
  /**
   * Provisioning record from `clinics.settings.tenant` — display only (the
   * readiness DECISION is Vercel-authoritative):
   *   active  → host registered · failed → last attempt failed·unknown → no record.
   */
  subdomainStatus: 'active' | 'failed' | 'unknown';
  /** Last provisioning error for the owner (shown next to the retry button). */
  subdomainError: string | null;
  services: { id: string; name: string }[];
  providers: { id: string; name: string; title: string | null; specialty: string | null }[];
  hasAds: boolean;
};

/**
 * Default section layout per activity — the ready-made template for new
 * subscribers. New clinics get this template automatically (no DB editing).
 */
export function defaultPublicPageSections(activityType: ActivityType): Record<PublicSectionKey, boolean> {
  switch (activityType) {
    case 'imaging_center':
      return {
        hero: true, about: true, services: true, clinic_services: true, providers: false, hours: true,
        offers: false, gallery: true, beforeAfter: true, badges: true, contact: true,
        bookingCta: true, aiCta: true, qrShare: true,
        achievements: false, testimonials: false, articles: false, news: false,
      };
    case 'dental_lab':
      return {
        hero: true, about: true, services: true, clinic_services: true, providers: false, hours: true,
        offers: false, gallery: true, beforeAfter: true, badges: true, contact: true,
        bookingCta: true, aiCta: true, qrShare: true,
        achievements: false, testimonials: false, articles: false, news: false,
      };
    default:
      return {
        hero: true, about: true, services: true, clinic_services: true, providers: true, hours: true,
        offers: true, gallery: true, beforeAfter: true, badges: true, contact: true,
        bookingCta: true, aiCta: true, qrShare: true,
        achievements: false, testimonials: false, articles: false, news: false,
      };
  }
}

/** Read the public_profile blob, falling back to the activity default template. */
export function readPublicProfile(settings: unknown, activityType: ActivityType): PublicProfileSettings {
  const raw = (settings ?? {}) as { public_profile?: Record<string, unknown> | null };
  const p = (raw.public_profile ?? {}) as Record<string, unknown>;
  const defaults = defaultPublicPageSections(activityType);
  const stored = (p.sections ?? {}) as Record<string, unknown>;
  const sectionsOrder = normalizePublicSectionOrder(p.sections_order);
  return {
    description: typeof p.description === 'string' ? p.description : undefined,
    tagline: typeof p.tagline === 'string' ? p.tagline : undefined,
    about: typeof p.about === 'string' ? p.about : undefined,
    cover_url: typeof p.cover_url === 'string' ? p.cover_url : undefined,
    logo: typeof p.logo === 'string' ? p.logo : undefined,
    faq: Array.isArray(p.faq) ? p.faq as PublicProfileSettings['faq'] : undefined,
    insurance: typeof p.insurance === 'string' ? p.insurance : undefined,
    google_review_url: isHttpsUrl(p.google_review_url) ? p.google_review_url : undefined,
    google_review_enabled: p.google_review_enabled === true ||
      (p.google_review_enabled !== false && isHttpsUrl(p.google_review_url)),
    google_review_label: typeof p.google_review_label === 'string' && p.google_review_label.trim()
      ? p.google_review_label.trim().slice(0, 80)
      : DEFAULT_GOOGLE_REVIEW_LABEL,
    show_phone: p.show_phone === true,
    show_prices: p.show_prices === true,
    show_providers: p.show_providers !== false,
    discovery_enabled: p.discovery_enabled === true,
    social_links: (p.social_links ?? {}) as SocialLinks,
    social_share: normalizeSocialShareSettings(p.social_share ?? DEFAULT_SOCIAL_SHARE_SETTINGS),
    sections: { ...defaults, ...((p.sections ?? {}) as Record<string, unknown>) },
    sections_order: sectionsOrder,
    hidden_services: Array.isArray(p.hidden_services) ? p.hidden_services.map(String) : [],
    hidden_providers: Array.isArray(p.hidden_providers) ? p.hidden_providers.map(String) : [],
    display: readDisplaySettings(settings),
    theme: readTheme(settings),
  };
}

export async function resolveClinicPublicPageSlug(clinicId: string): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from('clinics')
    .select('slug')
    .eq('id', clinicId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error || typeof data?.slug !== 'string' || !data.slug) {
    const message = error?.message ?? 'Clinic not found';
    logEvent('public_config_slug_error', { clinicId, error: message }, 'error');
    throw new Error(message);
  }
  return data.slug;
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Tenant-scoped read for the owner screen (includes what to toggle). */
export async function getPublicPageConfig(clinicId: string): Promise<PublicPageConfig | null> {
  const { data, error } = await supabaseAdmin
    .from('clinics')
    .select('id, slug, public_id, email, settings, activity_type')
    .eq('id', clinicId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error || !data) {
    if (error) logEvent('public_config_get_error', { clinicId, error: error.message }, 'error');
    return null;
  }
  const activityType = normalizeActivityType(data.activity_type ?? 'clinic');
  const config = readPublicProfile(data.settings, activityType);
  const googleReviewSettings = resolveGoogleReviewSettings(data.settings, activityType, data.slug);

  // clinic_ads has no `deleted_at` column (20260833_clinic_ads_fix.sql) — asking
  // for it made the whole request fail, so `hasAds` was always false. The date
  // window also allows open-ended ads (null start/end) and matches the public
  // /api/booking/ads semantics.
  const today = new Date().toISOString().slice(0, 10);
  const [servicesRes, providersRes, adsRes] = await Promise.all([
    supabaseAdmin
      .from('clinic_services')
      .select('id, name')
      .eq('clinic_id', clinicId)
      .eq('active', true)
      .is('deleted_at', null),
    supabaseAdmin
      .from('providers')
      .select('id, name, title, specialty')
      .eq('clinic_id', clinicId)
      .is('deleted_at', null)
      .order('created_at', { ascending: true }),
    supabaseAdmin
      .from('clinic_ads')
      .select('id')
      .eq('clinic_id', clinicId)
      .eq('is_active', true)
      .or(`start_date.is.null,start_date.lte.${today}`)
      .or(`end_date.is.null,end_date.gte.${today}`)
      .limit(1),
  ]);

  const services = servicesRes.data;
  const providers = providersRes.data;
  const ads = adsRes.data;
  if (adsRes.error) {
    // Non-fatal: the public page configuration is still usable without ads.
    logEvent('public_config_ads_error', { clinicId, error: adsRes.error.message }, 'error');
  }

  // --- Tenant host readiness (P1) ------------------------------------------
  // The owner must be handed a URL that WORKS. Provisioning is best-effort, so
  // the DB record can lag or its domain can be deleted by hand in Vercel: the
  // verdict reads the Vercel project listing (cached 60s, one call per request)
  // and the DB value is only DISPLAYED next to the retry button.
  const tenantRecord = ((data.settings ?? {}) as { tenant?: ClinicTenantProvisioning }).tenant;
  const registeredHosts = await readVercelProjectDomainNames();
  const subdomainReady = isSubdomainIn(registeredHosts, data.slug);
  const canonicalUrl = tenantPublicUrl(data.slug, subdomainReady);
  const subdomainStatus: PublicPageConfig['subdomainStatus'] = subdomainReady
    ? 'active'
    : tenantRecord?.subdomain_status === 'failed'
      ? 'failed'
      : 'unknown';
  // A stale error must never be shown for a host that IS registered.
  const subdomainError = subdomainReady ? null : tenantRecord?.subdomain_error ?? null;

  return {
    ...config,
    print_config: readClinicPrintConfig(data.settings),
    ...googleReviewSettings,
    slug: data.slug,
    public_id: data.public_id ?? null,
    email: data.email ?? config.social_links?.email ?? null,
    pageUrl: `/${encodeURIComponent(data.slug)}`,
    canonicalUrl,
    subdomainReady,
    subdomainStatus,
    subdomainError,
    services: (services ?? []).map((s) => ({ id: s.id, name: s.name })),
    providers: (providers ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      title: p.title ?? null,
      specialty: p.specialty ?? null,
    })),
    hasAds: (ads?.length ?? 0) > 0,
  };
}

/**
 * Tenant-scoped update of the public page configuration. Writes only into
 * clinics.settings.public_profile JSONB (additive — no schema change).
 * Validation + tenant isolation must happen before calling this.
 */
export async function updatePublicPageConfig(
  clinicId: string,
  patch: Partial<PublicProfileSettings>
): Promise<{ ok: boolean; message?: string }> {
  const { data: current, error: readError } = await supabaseAdmin
    .from('clinics')
    .select('settings, activity_type')
    .eq('id', clinicId)
    .is('deleted_at', null)
    .maybeSingle();
  if (readError || !current) {
    logEvent('public_config_find_error', { clinicId, error: readError?.message ?? 'not found' }, 'error');
    return { ok: false, message: 'Clinic not found' };
  }

  const settings = { ...(current.settings ?? {}) };
  const existing = (settings.public_profile ?? {}) as Record<string, unknown>;
  const activityType = normalizeActivityType(current.activity_type ?? 'clinic');
  const hasGoogleReviewPatch =
    patch.google_review_url !== undefined ||
    patch.google_review_enabled !== undefined ||
    patch.google_review_label !== undefined;
  if (hasGoogleReviewPatch && !supportsGoogleReviewSettings(activityType)) {
    return { ok: false, message: 'Google review links are only supported for clinics and imaging centers' };
  }

  const updated: Record<string, unknown> = { ...existing };

  // Scalar/profile fields (with empty-string → delete so users can clear them).
  const scalarFields: (keyof PublicProfileSettings)[] = [
    'description', 'tagline', 'about', 'cover_url', 'logo', 'insurance',
    'show_phone', 'show_prices', 'google_review_url', 'google_review_enabled', 'google_review_label',
    'show_providers', 'discovery_enabled',
  ];
  for (const key of scalarFields) {
    const v = patch[key];
    if (v === undefined) continue;
    if (v === '' || v === null) delete updated[key];
    else updated[key] = v;
  }

  if (patch.google_review_enabled === true && !isHttpsUrl(updated.google_review_url)) {
    return { ok: false, message: 'A valid Google review URL is required to enable the button' };
  }

  if (patch.faq !== undefined) updated.faq = patch.faq;

  // social_links — merge only provided keys; empty strings mean delete a link.
  if (patch.social_links !== undefined) {
    const base = (existing.social_links ?? {}) as Record<string, unknown>;
    const merged = { ...base };
    for (const [k, v] of Object.entries(patch.social_links)) {
      if (v === '' || v === null || v === undefined) delete merged[k];
      else merged[k] = v;
    }
    updated.social_links = merged;
  }

  if (patch.social_share !== undefined) {
    const base = normalizeSocialShareSettings(existing.social_share);
    updated.social_share = normalizeSocialShareSettings({
      ...base,
      ...patch.social_share,
      enabled: { ...base.enabled, ...patch.social_share.enabled },
    });
  }

  // sections — merge with the activity-aware defaults.
  if (patch.sections !== undefined) {
    const defaults = defaultPublicPageSections(activityType);
    const base = (existing.sections ?? {}) as Record<string, unknown>;
    const merged = { ...defaults, ...base };
    for (const [k, v] of Object.entries(patch.sections)) {
      if (typeof v === 'boolean') merged[k] = v;
    }
    updated.sections = merged;
  }

  if (patch.sections_order !== undefined) {
    const input = patch.sections_order;
    if (!Array.isArray(input) || input.some((key) => !PUBLIC_SECTION_ORDER_KEYS.includes(key))) {
      return { ok: false, message: 'sections_order contains an unknown section' };
    }
    updated.sections_order = normalizePublicSectionOrder(input);
  }

  // hidden services/providers — replace whole arrays whenever provided.
  if (Array.isArray(patch.hidden_services)) {
    updated.hidden_services = patch.hidden_services.map(String);
  }
  if (Array.isArray(patch.hidden_providers)) {
    updated.hidden_providers = patch.hidden_providers.map(String);
  }

  // display controls — strictly validated bounded enums; reject the whole
  // patch on any unknown key/value (no silent coercion, no CSS passthrough).
  if (patch.display !== undefined) {
    const validatedDisplay = validateDisplayPatch(patch.display);
    if ('value' in validatedDisplay) {
      const base = (existing.display ?? {}) as Record<string, unknown>;
      updated.display = { ...base, ...validatedDisplay.value };
    } else {
      return { ok: false, message: validatedDisplay.message };
    }
  }

  // theme — strictly validated bounded values; reject the whole patch on
  // any unknown key/value (no silent coercion, hex only, no CSS passthrough).
  if (patch.theme !== undefined) {
    const validatedTheme = validateThemePatch(patch.theme);
    if ('value' in validatedTheme) {
      const base = (existing.theme ?? {}) as Record<string, unknown>;
      updated.theme = { ...base, ...validatedTheme.value };
    } else {
      return { ok: false, message: validatedTheme.message };
    }
  }

  settings.public_profile = updated;

  const { data, error } = await supabaseAdmin
    .from('clinics')
    .update({ settings })
    .eq('id', clinicId)
    .is('deleted_at', null)
    .select('id, slug')
    .single();

  if (error || !data) {
    logEvent('public_config_save_error', { clinicId, error: error?.message ?? 'no row' }, 'error');
    return { ok: false, message: 'Failed to save public page configuration' };
  }

  const revalidatePublicPage =
    patch.logo !== undefined ||
    patch.google_review_url !== undefined ||
    patch.google_review_enabled !== undefined ||
    patch.google_review_label !== undefined;
  if (revalidatePublicPage && typeof data.slug === 'string') {
    const slugPath = `/${encodeURIComponent(data.slug)}`;
    revalidatePath(slugPath);
    revalidatePath(`${slugPath}/reviews`);
    revalidatePath(`/c/${encodeURIComponent(data.slug)}`);
  }

  logEvent('public_config_saved', { clinic_id: clinicId });
  return { ok: true };
}

/** Save print options at clinics.settings.print_config (separate from public_profile). */
export async function updateClinicPrintConfig(
  clinicId: string,
  input: unknown
): Promise<{ ok: boolean; message?: string }> {
  if (!isClinicPrintConfig(input)) {
    return { ok: false, message: 'Invalid print configuration' };
  }

  const { data: current, error: readError } = await supabaseAdmin
    .from('clinics')
    .select('settings')
    .eq('id', clinicId)
    .is('deleted_at', null)
    .maybeSingle();
  if (readError || !current) {
    logEvent('clinic_print_config_find_error', { clinicId, error: readError?.message ?? 'not found' }, 'error');
    return { ok: false, message: 'Clinic not found' };
  }

  const settings = { ...(current.settings ?? {}) };
  const existing = settings.print_config;
  const existingConfig = existing && typeof existing === 'object' && !Array.isArray(existing)
    ? existing as Record<string, unknown>
    : {};
  const existingLabels = readClinicPrintConfig(settings).labels ?? {};
  settings.print_config = {
    ...existingConfig,
    ...input,
    ...(input.labels ? { labels: { ...existingLabels, ...input.labels } } : {}),
  };

  const { data, error } = await supabaseAdmin
    .from('clinics')
    .update({ settings })
    .eq('id', clinicId)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();
  if (error || !data) {
    logEvent('clinic_print_config_save_error', { clinicId, error: error?.message ?? 'no row' }, 'error');
    return { ok: false, message: 'Failed to save print configuration' };
  }

  logEvent('clinic_print_config_saved', { clinic_id: clinicId });
  return { ok: true };
}
