'use client';

import { Children, Fragment, cloneElement, isValidElement, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';
import { CalendarCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { ACTIVITY_TYPE_LABELS_AR } from '@/lib/services/activityTypes';
import type { ActivityPublicSpace } from '@/lib/services/activityPublicSpace';
import { displayPublicClinicName, extractClinicNameFromWelcomeTicker } from '@/lib/services/askClinicPresentation';
import { clinicMapsUrl } from '@/lib/services/clinicMapsUrl';
import { buildPublicWhatsAppHref } from '@/lib/utils/whatsapp';
import { ShareSection } from '@/components/public/ShareSection';
import SocialShareBar from '@/components/clinic/SocialShareBar';
import PublicGalleryLightbox from '@/components/public/PublicGalleryLightbox';
import ImageCarousel from '@/components/public/ImageCarousel';
import HoursStatusBadge from '@/components/public/HoursStatusBadge';
import { ownerLoginUrl } from '@/lib/services/dashboardPaths';
import FloatingChatWidget from '@/components/chat/FloatingChatWidget';
import PublicClinicLocaleProvider from '@/components/public/PublicClinicLocaleProvider';
import BeforeAfterSection from '@/components/public/BeforeAfterSection';
import AchievementsSection from '@/components/public/AchievementsSection';
import { publicGalleryImageSrc, publicGalleryImageSrcSet } from '@/lib/media/publicGalleryImages';
import ClinicArticleCard from '@/components/public/ClinicArticleCard';
import { useLocale, useTranslations } from 'next-intl';
import LanguageToggle, { shouldShowLanguageToggle } from '@/components/public/LanguageToggle';

// Map loads only on the client (CDN Leaflet) — never during SSR.
const PublicLocationMap = dynamic(() => import('@/components/public/PublicLocationMap'), {
  ssr: false,
  loading: () => <div className="h-64 animate-pulse rounded-2xl bg-slate-200" />,
});

/**
 * Shared chrome for activity public spaces (Phase C + redesign).
 * Renders tenant identity + CTAs genuinely common across clinic /
 * imaging-center / dental-lab spaces. Activity-specific sections live in
 * the per-activity components, not here.
 *
 * Visual language: modern, premium, medical — dark glass panels, subtle
 * gradient hero, teal/cyan accent, entrance animations gated behind
 * `prefers-reduced-motion`, RTL-first.
 */

const WEEKDAY_NAMES_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEKDAY_NAMES_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function uniqueLocationParts(...parts: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of parts) {
    const value = part?.trim().replace(/\s+/g, ' ');
    const normalized = value?.toLocaleLowerCase();
    if (!value || !normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(value);
  }

  return result;
}

/** Gallery categories (Phase 2) — kept local: the service module imports
 * node crypto + supabase admin and must never reach the client bundle. */
const GALLERY_CATEGORIES = [
  { value: 'clinic', labelKey: 'galleryClinic', icon: '🏥' },
  { value: 'team', labelKey: 'galleryTeam', icon: '👥' },
  { value: 'equipment', labelKey: 'galleryEquipment', icon: '🩺' },
  { value: 'cases', labelKey: 'galleryCases', icon: '📋' },
  { value: 'other', labelKey: 'galleryOther', icon: '📁' },
] as const;

function flattenPageChildren(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement(child) && child.type === Fragment
      ? flattenPageChildren((child.props as { children?: ReactNode }).children)
      : [child],
  );
}

function getElementText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(getElementText).join(' ');
  if (isValidElement(node)) return getElementText((node.props as { children?: ReactNode }).children);
  return '';
}

function publicChildSectionKey(node: ReactNode): string {
  if (isValidElement<{ sectionKey?: string }>(node) && node.props.sectionKey === 'clinic_services') {
    return 'clinic_services';
  }
  const text = getElementText(node);
  if (/عروض وإعلانات|Offers and announcements/.test(text)) return 'offers';
  if (/الأطباء|مقدمو الخدمة|Doctors/.test(text)) return 'providers';
  if (/ساعات العمل|Working hours/.test(text)) return 'hours';
  if (/مكان العمل والتواصل|معلومات المركز|معلومات المختبر|Location and contact/.test(text)) return 'contact';
  if (/جاهز للخطوة التالية|Ready for the next step/.test(text)) return 'bookingCta';
  if (/الخدمات|خدمات التصوير|خدمات المختبر|Our services|Imaging services|Laboratory services/.test(text)) return 'services';
  if (/قبل وبعد|Before and after/.test(text)) return 'beforeAfter';
  if (/التعاون|مشغول في العمل|Work with us/.test(text)) return 'about';
  return 'services';
}

function normalizedPublicText(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}

/** Remove repeated public media by URL at the presentation layer. */
export function uniquePublicMediaItems<T extends { media_type: string; public_url: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const url = item.public_url?.trim();
    if (!url) return false;
    const key = `${item.media_type}:${url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Keep one instance of each non-empty news message for the ticker loop. */
export function uniquePublicNewsItems<T extends { text: string }>(items: T[]): T[] {
  const uniqueMessages = Array.from(new Set(items.map((item) => (item.text ?? '').trim()))).filter(Boolean);
  const seen = new Set<string>();
  return items.filter((item) => {
    const rawText = (item.text ?? '').trim();
    const key = normalizedPublicText(rawText);
    if (!key || seen.has(key)) return false;
    if (!uniqueMessages.includes(rawText)) return false;
    seen.add(key);
    return true;
  });
}

/** Sanitize testimonials for display without inventing patient identities. */
export function cleanPublicTestimonials(items: ActivityPublicSpace['testimonials']) {
  const seen = new Set<string>();
  return items.flatMap((item) => {
    const content = (item.content ?? '').replace(/[★☆⭐🌟]/g, '').replace(/\s+/g, ' ').trim();
    const contentKey = normalizedPublicText(content);
    if (!contentKey || seen.has(contentKey)) return [];
    seen.add(contentKey);

    const patientName = (item.patient_name ?? '').trim();
    const genericName = /^(?:مراجع(?:ة)?(?: موثق(?:ة)?)?|إحدى مراجعات المركز|أحد مراجعي المركز|مراجع(?:ة)? المركز)$/i.test(patientName);
    const rating = Number(item.rating);
    return [{
      ...item,
      content,
      patient_name: !patientName || genericName ? 'مراجع موثق' : patientName,
      rating: Number.isFinite(rating) ? Math.max(1, Math.min(5, Math.round(rating))) : 5,
    }];
  });
}

export function formatTime(time: string, locale: string = 'ar'): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(time ?? '');
  if (!match) return time;
  const h = Number(match[1]);
  const m = match[2];
  if (locale === 'en') {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(2000, 0, 1, h, Number(m))));
  }
  const suffix = h >= 12 ? 'م' : 'ص';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix}`;
}

/** Deterministic initials-based brand mark when no logo is uploaded. */
export function themeRadius(shape: string | undefined): number {
  switch (shape) {
    case 'squared': return 10;
    case 'rounded': return 18;
    default: return 9999;
  }
}

export function themePadSize(size: string | undefined): { px: number; py: number; fontSize: number } {
  switch (size) {
    case 'small': return { px:16, py:8, fontSize:13 };
    case 'large': return { px:32, py:16, fontSize:17 };
    default: return { px:22, py:12, fontSize:15 };
  }
}

export function tickerDuration(speed: string | undefined): number {
  switch (speed) {
    case 'slow': return 45;
    case 'fast': return 15;
    default: return 28;
  }
}

/** PHASE 2 — news ticker bar height (owner-bounded enum → approved class). */
export function newsHeightClass(size: string | undefined): string {
  switch (size) {
    case 'xs': return 'h-8';
    case 'sm': return 'h-12';
    case 'lg': return 'h-20';
    case 'xl': return 'h-24';
    default: return 'h-16'; // md — larger default per owner fix (old bar was tiny)
  }
}

/** PHASE 2 — news ticker font scale (owner-bounded enum → approved class). */
export function newsFontClass(font: string | undefined): string {
  switch (font) {
    case 'sm': return 'text-sm';
    case 'lg': return 'text-lg';
    case 'xl': return 'text-xl';
    case '2xl': return 'text-2xl';
    default: return 'text-base'; // base — readable default (old was text-xs)
  }
}

export function InitialsBrandMark({
  name,
  className = 'h-20 w-20 text-2xl',
}: {
  name: string;
  className?: string;
}) {
  const trimmed = name.trim();
  const initials = trimmed
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join('');
  return (
    <span
      aria-hidden="true"
      className={`flex items-center justify-center rounded-2xl border border-teal-400/40 bg-gradient-to-br from-teal-500/20 via-slate-800 to-slate-900 font-extrabold text-teal-200 shadow-inner ${className}`}
    >
      {initials || name.charAt(0)}
    </span>
  );
}

function BrandLogo({ space, displayName, size = 'lg' }: { space: ActivityPublicSpace; displayName: string; size?: 'lg' | 'sm' }) {
  const t = useTranslations('publicPage');
  const cls =
    size === 'lg'
      ? 'h-16 w-16 rounded-3xl border-2 border-teal-400/50 object-cover shadow-lg shadow-teal-500/10 aspect-square sm:h-24 sm:w-24'
      : 'h-12 w-12 rounded-xl border border-teal-400/40 object-cover';
  if (space.logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={space.logo} alt={t('logoAlt', { name: displayName })} className={cls} />;
  }
  return (
    <InitialsBrandMark name={displayName} className={size === 'lg' ? 'h-16 w-16 text-2xl sm:h-24 sm:w-24 sm:text-3xl' : 'h-12 w-12 text-lg'} />
  );
}

function StaggerReveal({
  children,
  delay = 0,
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <div className={`animate-reveal ${className}`} style={delay ? { animationDelay: `${delay}ms` } : undefined}>
      {children}
    </div>
  );
}

function RevealSection({
  children,
  className = '',
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.16 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`section-reveal ${visible ? 'is-visible' : ''} ${className}`.trim()}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}

export function ActivitySpaceChrome(props: {
  space: ActivityPublicSpace & { subscriptionExpired?: boolean };
  headline: string;
  children: React.ReactNode;
}) {
  const chrome = <ActivitySpaceChromeContent {...props} />;
  return props.space.slug === 'hala-clinic'
    ? <PublicClinicLocaleProvider>{chrome}</PublicClinicLocaleProvider>
    : chrome;
}

function ActivitySpaceChromeContent({
  space,
  headline,
  children,
}: {
  space: ActivityPublicSpace & { subscriptionExpired?: boolean };
  headline: string;
  children: React.ReactNode;
}) {
  const locale = useLocale();
  const t = useTranslations('publicPage');
  const activityTypeLabel = locale === 'en'
    ? space.activityType === 'imaging_center'
      ? t('imagingCenterType')
      : space.activityType === 'dental_lab'
        ? t('dentalLabType')
        : t('dentalClinicType')
    : ACTIVITY_TYPE_LABELS_AR[space.activityType];
  const welcomeClinicName = space.slug === 'hala-clinic'
    ? extractClinicNameFromWelcomeTicker(t('welcomeTicker'), locale)
    : null;
  const displayName = welcomeClinicName
    ?? displayPublicClinicName(space.name, space.activityType, activityTypeLabel);
  const locationParts = uniqueLocationParts(space.city, space.area, space.address);
  const displayHeadline = displayPublicClinicName(headline, space.activityType);
  /** Section visibility toggle (default: visible when unset) — owner-controlled. */
  const on = (key: string) => space.sections?.[key] !== false;
  const showBooking = on('bookingCta');
  const showAi = on('aiCta');
  const subscriptionExpired = space.subscriptionExpired === true;
  const d = space.display;
  const bodyScale =
    d?.body_text === 'small' ? ' text-sm' : d?.body_text === 'large' ? ' text-lg' : ' text-base';
  const headingCls =
    d?.heading === 'small'
      ? 'text-3xl font-extrabold tracking-tight sm:text-4xl'
      : d?.heading === 'large'
        ? 'text-5xl font-extrabold tracking-tight sm:text-6xl'
        : 'text-4xl font-extrabold tracking-tight sm:text-5xl';
  const themeTextColor = space.theme?.text_color ?? '#0f172a';
  const linkColor = space.theme?.link_color ?? '#0f766e';
  const uniqueMedia = uniquePublicMediaItems(space.media ?? []);
  const galleryImages = (space.media ?? []).filter(
    (item) => item.media_type === 'image' && item.public_url?.trim()
  );
  const galleryVideos = (space.media ?? []).filter(
    (item) => item.media_type === 'video' && item.public_url?.trim()
  );
  const tickerNews = uniquePublicNewsItems(space.news ?? []);
  const mapsUrl = clinicMapsUrl({
    name: displayName,
    city: space.city,
    address: [space.area, space.address].filter(Boolean).join('، '),
    latitude: space.latitude,
    longitude: space.longitude,
    google_maps_url: space.google_maps_url,
  });
  const aboutFeatures = (space.about ?? '')
    .split(/\r?\n|(?=✔️?)/)
    .map((feature) => feature.replace(/^✔️?\s*/, '').trim())
    .filter(Boolean);
  const sectionPosition = (key: string) => {
    const index = space.sectionOrder.indexOf(key);
    return index < 0 ? space.sectionOrder.length : index;
  };
  const orderedActivitySections = flattenPageChildren(children).map((child, index) => {
    const key = publicChildSectionKey(child);
    if (key === 'clinic_services' && space.sections?.clinic_services === false) return null;
    if (!isValidElement(child)) {
      return <div key={`public-activity-section-${index}`} style={{ order: sectionPosition(key) }}>{child}</div>;
    }
    const element = child as ReactElement<{ className?: string; style?: CSSProperties }>;
    return cloneElement(element, {
      key: element.key ?? `public-activity-section-${index}`,
      className: [element.props.className, 'mx-auto w-full max-w-5xl px-4'].filter(Boolean).join(' '),
      style: { ...element.props.style, order: sectionPosition(key) },
    });
  });

  // Public Chat UX (Phase 8): the conversation opens INSIDE this public page
  // via the FloatingChatWidget (embedded ChatInterface) — never a redirect to
  // /chat. The widget keeps clinic scope from the same `space.clinicId`.
  const [chatSignal, setChatSignal] = useState(0);
  const [chatPrompt, setChatPrompt] = useState<string | null>(null);
  const [ownerAuthenticated, setOwnerAuthenticated] = useState(false);
  const openChat = () => setChatSignal((n) => n + 1);
  useEffect(() => {
    let mounted = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) setOwnerAuthenticated(Boolean(session?.user));
    });

    void supabase.auth.getUser().then(({ data: { user } }) => {
      if (mounted) setOwnerAuthenticated(Boolean(user));
    }).catch(() => {
      if (mounted) setOwnerAuthenticated(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const onOpenChat = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: unknown }>).detail;
      setChatPrompt(typeof detail?.message === 'string' ? detail.message : null);
      setChatSignal((n) => n + 1);
    };
    window.addEventListener('clinic-chat:open', onOpenChat as EventListener);
    return () => window.removeEventListener('clinic-chat:open', onOpenChat as EventListener);
  }, []);

  return (
    <div dir={locale === 'en' ? 'ltr' : 'rtl'} className={`public-clinic-page min-h-screen${bodyScale}`} style={{ backgroundColor: '#f8fafc', color: themeTextColor }} >
      {/* Floating wellness blobs + bubbles (calm, reduced-motion safe) */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-32 right-[-5%] h-[28rem] w-[28rem] rounded-full bg-brand-cyan/15 blur-3xl animate-float-slow" />
        <div className="absolute top-1/4 left-[-8%] h-80 w-80 rounded-full bg-brand-emerald/10 blur-3xl animate-float-slower" />
        <div className="absolute bottom-[-10%] left-1/3 h-96 w-96 rounded-full bg-cyan-400/10 blur-3xl animate-float-slow" />
        <span className="absolute top-[18%] right-[12%] h-3 w-3 rounded-full bg-brand-cyan/30 animate-drift" />
        <span className="absolute top-[30%] left-[18%] h-2 w-2 rounded-full bg-brand-emerald/30 animate-drift" style={{ animationDelay: '2s' }} />
        <span className="absolute top-[12%] left-[38%] h-2.5 w-2.5 rounded-full bg-cyan-400/30 animate-drift" style={{ animationDelay: '4s' }} />
      </div>

      {ownerAuthenticated && (
        <div className="sticky top-3 z-20 mx-auto flex w-fit flex-wrap items-center justify-center gap-3 px-4">
          <a
            href={ownerLoginUrl(space.slug)}
            className="mt-3 inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white/80 px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-lg shadow-slate-900/5 backdrop-blur transition hover:-translate-y-0.5 hover:border-brand-cyan/60 hover:text-brand-cyan"
            style={{ color: linkColor }}
          >
            {t('ownerLogin')}
          </a>
        </div>
      )}

      <main className="flex flex-col">
        {/* PHASE L — ticker follows the owner-saved page order. */}
        {on('news') && tickerNews.length > 0 && (
          <div
            dir="ltr"
            className={`flex items-center overflow-hidden border-b border-white/10 ${newsHeightClass(d?.news_height)}`}
            style={{ order: sectionPosition('news'), backgroundColor: space.theme?.primary_color ?? '#0e7490' }}
          >
            <div
              className={`flex w-max animate-ticker [animation-direction:reverse] items-center gap-10 px-4 ${newsFontClass(d?.news_font)}`}
              style={{ animationDuration: `${tickerDuration((tickerNews[0] ?? {}).speed as string | undefined)}s` }}
            >
              {[...tickerNews, ...tickerNews].map((n, i) => (
                <a
                  key={`${n.id}-loop-${i}`}
                  href={n.link ?? undefined}
                  target={n.link ? '_blank' : undefined}
                  rel="noopener noreferrer"
                  dir="rtl"
                  className="whitespace-nowrap text-xs font-medium"
                  style={{ color: n.text_color ?? '#ffffff' }}
                >
                  {(locale === 'en' && n.text === 'مرحبا بكم في عيادة حلا لجراحة وطب الاسنان'
                    ? t('welcomeTicker')
                    : locale === 'en' && n.text === 'ألم الأسنان — متى يكون خطيراً ويتطلب زيارة الطبيب فوراً؟'
                      ? t('newsToothPain')
                      : n.text)}{n.link ? ' ↗' : ''}
                </a>
              ))}
            </div>
          </div>
        )}
        {/* Hero — cover image is its own clean band (no text on top); copy sits
            in a separate section below, so the owner's cover stays readable
            with owner-controlled blur / focus point / vertical offset. */}
        <section style={{ order: sectionPosition('hero') }}>
          <div className="relative max-h-[280px] overflow-hidden sm:max-h-[340px]" style={{ height: `${d?.cover_height ?? 384}px` }}>
            {space.coverUrl && !/facebook\.com|fbcdn\.net|instagram\.com/i.test(space.coverUrl) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={publicGalleryImageSrc(space.coverUrl.replace(/[^a-zA-Z0-9:/._~?-]/g, ''), 1200)}
                srcSet={publicGalleryImageSrcSet(space.coverUrl.replace(/[^a-zA-Z0-9:/._~?-]/g, ''))}
                sizes="100vw"
                alt={t('coverAlt', { name: displayName })}
                loading="eager"
                onError={(event) => {
                  event.currentTarget.removeAttribute('srcset');
                  event.currentTarget.src = space.coverUrl ?? '';
                }}
                className="h-full w-full"
                style={{
                  objectFit: d?.cover_fit ?? 'cover',
                  objectPosition: `${d?.cover_position ?? 'center'} ${d?.cover_offset_y ?? 50}%`,
                  filter: d?.cover_blur ? `blur(${d.cover_blur}px)` : undefined,
                  // Slight overscale so blur edges never show a hard cutoff.
                  transform: d?.cover_blur ? 'scale(1.03)' : undefined,
                }}
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-br from-brand-cyan/15 via-white to-brand-emerald/10" />
            )}
          </div>
        </section>

        {/* Hero copy — dedicated section below the cover */}
        <section className="bg-white" style={{ order: sectionPosition('hero') }}>
          <div className="mx-auto max-w-5xl px-4 pt-12 text-center sm:pt-16">
            <StaggerReveal>
              <div className="mb-6 flex items-center justify-center gap-4">
                <BrandLogo space={space} displayName={displayName} />
                {shouldShowLanguageToggle(space.slug) && <LanguageToggle slug={space.slug} />}
              </div>
            </StaggerReveal>
            <StaggerReveal delay={80}>
              <h1 className={`${headingCls} bg-gradient-to-l from-cyan-700 via-teal-700 to-emerald-700 bg-clip-text text-transparent`}>{displayName}</h1>
            </StaggerReveal>
            <StaggerReveal delay={140}>
              {space.activityType !== 'clinic' && (
                <p className="mx-auto mb-3 inline-block rounded-full border border-brand-cyan/30 bg-brand-cyan/10 px-4 py-1 text-xs font-semibold uppercase tracking-widest text-brand-cyan">
                  {activityTypeLabel}
                </p>
              )}
              {space.tagline && <p className="mt-3 text-lg font-medium text-brand-cyan/90">{space.tagline}</p>}
            </StaggerReveal>
            <StaggerReveal delay={200}>
              {locationParts.length > 0 && (
                <p className="mt-3 text-sm font-medium text-slate-500">
                  📍 {locationParts.join(' — ')}
                </p>
              )}
            </StaggerReveal>
            <StaggerReveal delay={230}>
              {space.workingHours.length > 0 && <HoursStatusBadge slug={space.slug} />}
            </StaggerReveal>
            {space.description && (
              <StaggerReveal delay={260}>
                <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600">
                  {space.description}
                </p>
              </StaggerReveal>
            )}
            <StaggerReveal delay={320}>
              <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                {showBooking && (
                  subscriptionExpired ? (
                    <motion.button
                      type="button"
                      disabled
                      title={t('bookingUnavailable')}
                      aria-disabled="true"
                      className="inline-flex cursor-not-allowed items-center justify-center gap-3 rounded-2xl bg-gradient-to-l from-cyan-500 via-emerald-400 to-cyan-500 px-8 py-4 text-lg font-black text-slate-950 opacity-60 shadow-[0_0_30px_rgba(34,211,238,0.5)]"
                    >
                      <CalendarCheck className="h-5 w-5" aria-hidden="true" />
                      {t('bookingUnavailable')}
                    </motion.button>
                  ) : (
                    <motion.a
                      href={space.bookingUrl}
                      animate={{
                        boxShadow: [
                          '0 0 20px rgba(34,211,238,0.4)',
                          '0 0 40px rgba(34,211,238,0.8)',
                          '0 0 20px rgba(34,211,238,0.4)',
                        ],
                      }}
                      transition={{ duration: 2, repeat: Infinity }}
                      whileHover={{ scale: 1.05, boxShadow: '0 0 50px rgba(34,211,238,0.9)' }}
                      whileTap={{ scale: 0.98 }}
                      className="inline-flex items-center justify-center gap-3 rounded-2xl bg-gradient-to-l from-cyan-500 via-emerald-400 to-cyan-500 px-8 py-4 text-lg font-black text-slate-950 shadow-[0_0_30px_rgba(34,211,238,0.5)] transition-transform hover:scale-105 hover:shadow-[0_0_50px_rgba(34,211,238,0.9)]"
                    >
                      <CalendarCheck className="h-5 w-5" aria-hidden="true" />
                      {t('bookNow')} ⚡
                    </motion.a>
                  )
                )}
                {showAi && (
                  <button
                    type="button"
                    onClick={openChat}
                    disabled={subscriptionExpired}
                    title={subscriptionExpired ? t('chatUnavailable') : undefined}
                    className="inline-flex items-center justify-center rounded-full border border-cyan-300 bg-white/70 px-8 py-3.5 text-base font-semibold text-slate-700 backdrop-blur transition hover:-translate-y-0.5 hover:border-brand-cyan hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {subscriptionExpired ? t('chatUnavailable') : `💬 ${t('talkToAssistant')}`}
                  </button>
                )}
              </div>
            </StaggerReveal>
            <StaggerReveal delay={380}>
              <p className="mt-4 text-xs text-slate-500">
                {t('directAssistant')} {displayName} — {t('availableAroundClock')}
              </p>
            </StaggerReveal>
          </div>
        </section>

        {space.socialShare.order.some((item) => space.socialShare.enabled[item]) && (
          <section
            className="border-b border-slate-200/70 bg-white pb-12 pt-5 text-center sm:pb-16"
            style={{ order: sectionPosition('socialShare') }}
          >
            <StaggerReveal delay={440}>
              <SocialShareBar
                clinicSlug={space.slug}
                clinicName={displayName}
                settings={{ ...space.socialShare, instagramUrl: space.socialLinks.instagram }}
                className="!mt-0"
              />
            </StaggerReveal>
          </section>
        )}

        {/* PHASE C — Gallery/visual showcase is a PRIMARY element (position 4) */}
        {on('gallery') && (
          <div style={{ order: sectionPosition('gallery') }}>
            {galleryImages.length > 0 && (
              <section className="py-8 bg-slate-50/50">
                <div className="mx-auto max-w-7xl px-4 mb-6 text-center">
                  <h2 className="text-xl font-bold text-slate-800">{t('photoGallery')}</h2>
                  <p className="mt-1 text-sm text-slate-500">{t('galleryIntro')}</p>
                </div>

                <ImageCarousel media={galleryImages} />
              </section>
            )}
          </div>
        )}

        {on('gallery') && galleryVideos.length > 0 && (
          <section className="py-12 bg-slate-50/50" style={{ order: sectionPosition('gallery') + 1 }}>
            <div className="mx-auto max-w-7xl px-4 mb-8 text-center">
              <h2 className="text-2xl font-bold text-slate-800">{t('videoGallery')}</h2>
              <p className="mt-2 text-sm text-slate-500">{t('videoGalleryIntro')}</p>
            </div>
            <div className="mx-auto max-w-7xl px-4">
              <PublicGalleryLightbox
                media={galleryVideos}
                gapClassName="gap-4"
                itemClassName="w-[85vw] min-w-[280px] md:w-[400px] md:min-w-[350px]"
              />
            </div>
          </section>
        )}

        {/* Phase 4 — before/after case showcase (consent-gated, owner-managed) */}
        {on('beforeAfter') && space.beforeAfter.length > 0 && (
          <div style={{ order: sectionPosition('beforeAfter') }}>
            <RevealSection>
              <BeforeAfterSection items={space.beforeAfter} />
            </RevealSection>
          </div>
        )}

        {/* PHASE L — achievements trust cards (right after the gallery) */}
        {on('achievements') && space.achievements.length > 0 && (
          <div style={{ order: sectionPosition('achievements') }}>
            <RevealSection>
              <AchievementsSection items={space.achievements} />
            </RevealSection>
          </div>
        )}

        {/* Phase 5 — verifiable achievement badges */}
        {on('badges') && space.badges.length > 0 && (
          <section id="badges" className="mx-auto w-full max-w-7xl px-4 pt-12" style={{ order: sectionPosition('badges') }}>
            <div className="mb-6 text-center">
              <h2 className="text-xl font-bold text-slate-800">{t('badgesTitle')}</h2>
              <p className="mt-1 text-sm text-slate-500">{t('badgesSubtitle')}</p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {space.badges.map((b) => {
                const inner = (
                  <>
                    {b.icon_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={b.icon_url} alt={b.title} loading="lazy" className="h-12 w-12 rounded-xl object-cover" />
                    ) : (
                      <span aria-hidden className="text-3xl">🏅</span>
                    )}
                    <div className="min-w-0 text-right">
                      <p className="truncate text-sm font-bold text-slate-800">
                        {locale === 'en' && b.title === 'البورد الاردني لطب الاسنان' ? t('jordanianBoardDentistry') : b.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {[
                          locale === 'en' && b.issuer === 'جامعة الملك حسين' ? t('kingHusseinUniversity') : b.issuer,
                          b.year,
                        ].filter(Boolean).join(' · ') || '—'}
                      </p>
                    </div>
                  </>
                );
                return b.verify_url ? (
                  <a
                    key={b.id}
                    href={b.verify_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="public-card flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-cyan/50 hover:shadow-md"
                  >
                    {inner}
                    <span className="mr-auto text-[10px] font-semibold text-brand-cyan">{t('verify')} ↗</span>
                  </a>
                ) : (
                  <div key={b.id} className="public-card flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    {inner}
                  </div>
                );
              })}
            </div>
          </section>
        )}


        {/* Owner-managed about (shared across activities) */}
        {on('about') && space.about && (
          <div className="mx-auto max-w-3xl px-4 pt-10" style={{ order: sectionPosition('about') }}>
            <div className="public-card overflow-hidden rounded-[28px] border border-white/70 bg-white/65 p-6 shadow-[0_20px_55px_rgba(15,23,42,0.08)] backdrop-blur-xl sm:p-8">
              <div className="mb-5 flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-cyan-500/15 to-emerald-400/20 text-2xl">✦</span>
                <div>
                  <h2 className="text-xl font-extrabold text-slate-800">عن المنشأة</h2>
                  <p className="mt-0.5 text-xs text-slate-500">رعاية موثوقة، بخطوات واضحة</p>
                </div>
              </div>
              {aboutFeatures.length > 1 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {aboutFeatures.map((feature, index) => (
                    <div key={`${index}-${feature}`} className="animate-reveal flex items-start gap-3 rounded-2xl border border-emerald-100 bg-gradient-to-l from-emerald-50/90 to-white p-3.5 text-sm leading-relaxed text-slate-700 transition duration-300 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-[0_10px_25px_rgba(16,185,129,0.12)]" style={{ animationDelay: `${index * 90}ms` }}>
                      <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-500 text-xs font-black text-white shadow-[0_0_15px_rgba(16,185,129,0.28)]" aria-hidden="true">✓</span>
                      <span>{feature}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600">{space.about}</p>
              )}
            </div>
          </div>
        )}

        {/* Content */}
        <div className="contents">{orderedActivitySections}</div>

        {/* PHASE L — articles (education, after content). Patient reviews are
            combined with their average and rating distribution below the page. */}
        {on('articles') && space.articles.length > 0 && (
          <section id="articles" className="mx-auto w-full max-w-7xl scroll-mt-8 px-4 pb-14" style={{ order: sectionPosition('articles') }}>
            <h2 className="mb-6 text-center text-xl font-bold text-slate-800">{t('articles')}</h2>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {space.articles.map((art) => (
                <ClinicArticleCard
                  key={art.id}
                  article={art}
                  href={`/${space.slug}/articles/${encodeURIComponent(art.id)}`}
                  fallbackImage={space.coverUrl || space.logo}
                />
              ))}
            </div>
          </section>
        )}

        {/* QR / share */}
        {on('qrShare') && space.publicId && (
          <div style={{ order: sectionPosition('qrShare') }}>
            <ShareSection clinicName={displayName} publicId={space.publicId} pageUrl={space.pageUrl} />
          </div>
        )}

        <footer className="mt-6 border-t border-slate-200 py-10 text-center text-xs text-slate-500" style={{ order: space.sectionOrder.length + 1 }}>
          © AI-Receptions · {displayName} ·{' '}
          <a href="/" className="text-brand-cyan/80 hover:text-brand-cyan hover:underline">
            {t('platformName')}
          </a>
        </footer>
      </main>

      {showAi && !subscriptionExpired && <FloatingChatWidget clinicId={space.clinicId} clinicSlug={space.slug} clinicName={displayName} externalOpenSignal={chatSignal} chatPrompt={chatPrompt} activityType={space.activityType} />}

    </div>
  );
}

export function WorkingHoursBlock({ space }: { space: ActivityPublicSpace }) {
  const locale = useLocale();
  const t = useTranslations('publicPage');
  if (space.workingHours.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-500">
        {t('hoursNotUpdated')}
      </p>
    );
  }
  return (
    <div className="rounded-[28px] border border-white/70 bg-white/65 p-5 shadow-[0_18px_50px_rgba(15,23,42,0.07)] backdrop-blur-xl sm:p-6">
      <ul className="mt-5 grid gap-2 sm:grid-cols-2">
        {space.workingHours.map((hour) => (
          <li
            key={hour.weekday}
            className="public-card flex items-center justify-between rounded-2xl border border-white/80 bg-white/75 px-4 py-3 text-sm shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-cyan-200 hover:shadow-[0_10px_25px_rgba(6,182,212,0.12)]"
          >
            <span className="font-semibold text-slate-700">{(locale === 'en' ? WEEKDAY_NAMES_EN : WEEKDAY_NAMES_AR)[hour.weekday] ?? '—'}</span>
            <span className="text-slate-500" dir="ltr">
              {formatTime(hour.start_time, locale)} — {formatTime(hour.end_time, locale)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ContactBlock({ space }: { space: ActivityPublicSpace }) {
  const locale = useLocale();
  const t = useTranslations('publicPage');
  const activityTypeLabel = locale === 'en'
    ? space.activityType === 'imaging_center'
      ? t('imagingCenterType')
      : space.activityType === 'dental_lab'
        ? t('dentalLabType')
        : t('dentalClinicType')
    : ACTIVITY_TYPE_LABELS_AR[space.activityType];
  const welcomeClinicName = space.slug === 'hala-clinic'
    ? extractClinicNameFromWelcomeTicker(t('welcomeTicker'), locale)
    : null;
  const displayName = welcomeClinicName
    ?? displayPublicClinicName(space.name, space.activityType, activityTypeLabel);
  const whatsappHref = buildPublicWhatsAppHref(space.socialLinks?.whatsapp);
  const locationParts = uniqueLocationParts(space.city, space.area, space.address);
  const mapsUrl = clinicMapsUrl({
    name: displayName,
    city: space.city,
    address: uniqueLocationParts(space.area, space.address).join('، '),
    latitude: space.latitude,
    longitude: space.longitude,
    google_maps_url: space.google_maps_url,
  });

  return (
    <div className="public-card rounded-[28px] border border-white/70 bg-white/65 p-5 shadow-[0_18px_50px_rgba(15,23,42,0.07)] backdrop-blur-xl sm:p-6">
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-cyan-500/15 to-emerald-400/20 text-2xl">📍</span>
        <div>
          <p className="font-bold text-slate-800">{displayName}</p>
          {locationParts.length > 0 && (
            <p className="mt-1 text-sm text-slate-500">
              {locationParts.join(' — ')}
            </p>
          )}
        </div>
      </div>
      {space.phone && (
        <a href={`tel:${space.phone}`} className="mt-4 inline-flex items-center gap-2 rounded-full border border-cyan-100 bg-white/80 px-4 py-2 text-sm font-bold text-brand-cyan transition hover:-translate-y-0.5 hover:shadow-[0_0_20px_rgba(6,182,212,0.2)]" dir="ltr">
          📞 {space.phone}
        </a>
      )}
      {typeof space.latitude === 'number' && typeof space.longitude === 'number' && (
        <div className="mt-4">
          <div className="overflow-hidden rounded-2xl border border-slate-200">
            <PublicLocationMap lat={space.latitude} lng={space.longitude} label={displayPublicClinicName(space.name, space.activityType)} />
          </div>
          <a
            href={mapsUrl ?? `https://www.google.com/maps?q=${space.latitude},${space.longitude}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-block text-sm font-semibold text-brand-cyan hover:text-brand-cyan/80"
          >
            🗺️ {t('openGoogleMaps')}
          </a>
        </div>
      )}
      {!(typeof space.latitude === 'number' && typeof space.longitude === 'number') && mapsUrl && (
        <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-semibold text-brand-cyan hover:text-brand-cyan/80">
          🗺️ {t('openGoogleMaps')}
        </a>
      )}
      {Object.entries(space.socialLinks ?? {}).filter(([, v]) => Boolean(v)).length > 0 && (
        <div className="mt-5 flex flex-wrap gap-3">
          {space.socialLinks?.email && (
            <a href={`mailto:${space.socialLinks.email}`} aria-label={t('email')} title={space.socialLinks.email} className="group flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 transition-all duration-300 hover:-translate-y-1 hover:border-rose-200 hover:text-rose-600 hover:shadow-[0_0_22px_rgba(244,63,94,0.2)]" dir="ltr">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-rose-50 text-xl transition group-hover:bg-rose-500 group-hover:text-white">✉</span><span className="max-w-40 truncate">{t('email')}</span>
            </a>
          )}
          {space.socialLinks?.website && (
            <a href={space.socialLinks.website} target="_blank" rel="noopener noreferrer" aria-label={t('googleMapsLabel')} className="group flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 transition-all duration-300 hover:-translate-y-1 hover:border-cyan-200 hover:text-cyan-700 hover:shadow-[0_0_22px_rgba(6,182,212,0.2)]" dir="ltr">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-cyan-50 text-xl transition group-hover:bg-cyan-600 group-hover:text-white">🌐</span><span>{t('googleMapsLabel')}</span>
            </a>
          )}
          {space.socialLinks?.facebook && (
            <a href={space.socialLinks.facebook} target="_blank" rel="noopener noreferrer" aria-label={t('facebook')} className="group flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 transition-all duration-300 hover:-translate-y-1 hover:border-blue-200 hover:text-blue-700 hover:shadow-[0_0_22px_rgba(37,99,235,0.25)]" dir="ltr">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-blue-50 text-xl font-black text-blue-600 transition group-hover:bg-blue-600 group-hover:text-white">f</span><span>Facebook</span>
            </a>
          )}
          {space.socialLinks?.instagram && (
            <a href={space.socialLinks.instagram} target="_blank" rel="noopener noreferrer" aria-label={t('instagram')} className="group flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 transition-all duration-300 hover:-translate-y-1 hover:border-fuchsia-200 hover:text-fuchsia-700 hover:shadow-[0_0_22px_rgba(217,70,239,0.23)]" dir="ltr">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-fuchsia-50 text-xl text-fuchsia-600 transition group-hover:bg-gradient-to-br group-hover:from-amber-400 group-hover:via-pink-500 group-hover:to-violet-600 group-hover:text-white">◎</span><span>Instagram</span>
            </a>
          )}
          {whatsappHref && (
            <a href={whatsappHref} target="_blank" rel="noopener noreferrer" aria-label={t('whatsapp')} className="group flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 transition-all duration-300 hover:-translate-y-1 hover:border-green-200 hover:text-green-700 hover:shadow-[0_0_22px_rgba(34,197,94,0.25)]" dir="ltr">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-green-50 text-xl transition group-hover:bg-green-500 group-hover:text-white">☏</span><span>WhatsApp</span>
            </a>
          )}
        </div>
      )}
    </div>
  );
}


export function PublicMediaGallery({ space }: { space: ActivityPublicSpace }) {
  const t = useTranslations('publicPage');
  const media = uniquePublicMediaItems(space.media ?? []);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  if (space.sections?.gallery === false || media.length === 0) return null;
  const d = space.display ?? undefined;
  const gap =
    d?.gallery_spacing === 'compact' ? 'gap-2' : d?.gallery_spacing === 'roomy' ? 'gap-5' : 'gap-4';
  const titleScale =
    d?.section_title === 'small' ? 'text-base' : d?.section_title === 'large' ? 'text-2xl' : 'text-xl';

  // Category filter — only shown when the owner actually used ≥2 categories.
  const usedCategories = GALLERY_CATEGORIES.filter((c) =>
    media.some((m) => (m.category ?? 'other') === c.value)
  );
  const filtered =
    activeCategory === 'all'
      ? media
      : media.filter((m) => (m.category ?? 'other') === activeCategory);

  return (
    <section id="gallery" className="mx-auto w-full max-w-7xl px-4 py-12">
      <div className="mb-6 text-center">
        <h2 className={`font-bold text-slate-800 ${titleScale}`}>{t('workGallery')}</h2>
        <p className="mt-1 text-sm text-slate-500">{t('workGalleryIntro')}</p>
      </div>

      {usedCategories.length > 1 ? (
        <div className="mb-6 flex flex-wrap justify-center gap-2" role="tablist" aria-label={t('galleryCategories')}>
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === 'all'}
            onClick={() => setActiveCategory('all')}
            className={`rounded-full border px-4 py-1.5 text-sm transition ${
              activeCategory === 'all'
                ? 'border-cyan-600 bg-cyan-600 text-white'
                : 'border-slate-300 bg-white text-slate-600 hover:border-cyan-400 hover:text-cyan-700'
            }`}
          >
            🖼 {t('allGalleryItems')} ({media.length})
          </button>
          {usedCategories.map((c) => {
            const count = media.filter((m) => (m.category ?? 'other') === c.value).length;
            return (
              <button
                key={c.value}
                type="button"
                role="tab"
                aria-selected={activeCategory === c.value}
                onClick={() => setActiveCategory(c.value)}
                className={`rounded-full border px-4 py-1.5 text-sm transition ${
                  activeCategory === c.value
                    ? 'border-cyan-600 bg-cyan-600 text-white'
                    : 'border-slate-300 bg-white text-slate-600 hover:border-cyan-400 hover:text-cyan-700'
                }`}
              >
                {c.icon} {t(c.labelKey)} ({count})
              </button>
            );
          })}
        </div>
      ) : null}

      {/* PHASE 2 — MorphingDialog grid: each item springs open from its thumbnail */}
      <PublicGalleryLightbox media={filtered} gapClassName={gap} />
    </section>
  );
}
