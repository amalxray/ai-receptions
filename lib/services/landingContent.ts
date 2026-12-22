/**
 * LANDING PAGE CMS — service layer (platform-owner editable content).
 *
 * `landing_page_content` stores per-section JSON overrides for the public
 * landing page. `getLandingPageContent()` deep-merges the DB rows over the
 * static `landingCopy` defaults — a section missing from the DB (or a bad
 * row) falls back to the shipped copy, so the landing page can never break
 * from CMS data. Mutations go through /api/admin/* guarded by
 * `requirePlatformAdmin`.
 */
import { landingCopy } from '@/lib/landing/landing-copy';
import { sanitizeLandingSectionContent } from '@/lib/landing/sanitizeLandingContent';
import { describeLandingOrderDatabaseError, getLandingOrderDatabaseErrorFields, normalizeLandingPageOrder } from '@/lib/landing/landing-order';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { localStorageImageUrl } from '@/lib/media/localStorageImages';

export type LandingSectionRow = {
  id: string;
  section_key: string;
  content: unknown;
  updated_at: string;
  is_visible?: boolean;
  sort_order?: number;
  legacySeed?: boolean;
};

/** Section keys the editor exposes (mapped to landingCopy keys on merge). */
export const LANDING_SECTION_KEYS = [
  'hero',
  'features',
  'services',
  'for_doctors',
  'how_it_works',
  'compare',
  'faq',
  'pricing',
  'testimonials',
  'gallery',
  'cta',
  'results',
  'imaging',
  'clinic_ads',
  'lead_form',
  'footer',
  'urgency_bar',
  'seo',
  'colors',
  'site_identity',
] as const;
export type LandingSectionKey = (typeof LANDING_SECTION_KEYS)[number];

const STATIC_COPY_LOCKED_SECTIONS = new Set([
  'for_doctors',
  'how_it_works',
  'compare',
]);

const SECTION_TO_COPY_KEY: Record<string, string> = {
  hero: 'hero',
  features: 'features',
  services: 'services',
  for_doctors: 'forDoctors',
  how_it_works: 'howItWorks',
  compare: 'compare',
  faq: 'faq',
  testimonials: 'testimonials',
  urgency_bar: 'urgencyBar',
  seo: 'seo',
  colors: 'colors',
};

const ARABIC_LABELS: Record<string, string> = {
  hero: 'القسم الرئيسي (Hero)',
  features: 'المميزات',
  services: 'الخدمات والصور',
  for_doctors: 'للأطباء',
  how_it_works: 'كيف يعمل',
  compare: 'مقارنة مع/بدون',
  faq: 'الأسئلة الشائعة',
  pricing: 'خطط الاشتراك والأسعار',
  testimonials: 'آراء الأطباء',
  gallery: 'معرض الصور 🖼️',
  cta: 'الدعوة النهائية لاتخاذ إجراء',
  results: 'النتائج',
  imaging: 'الأشعة والملف الطبي',
  clinic_ads: 'إعلانات العيادات',
  lead_form: 'نموذج التواصل',
  footer: 'تذييل الصفحة',
  urgency_bar: 'شريط العرض العاجل',
  seo: 'إعدادات SEO',
  colors: 'ألوان CTA',
  site_identity: 'هوية المنصة',
};

export function landingSectionLabel(key: string): string {
  return ARABIC_LABELS[key] ?? key;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isUntouchedLegacyHeroSeed(content: unknown): boolean {
  if (!isPlainObject(content) || Object.keys(content).length !== 6) return false;
  return content.headline1 === 'كل مكالمة ما ردّيت عليها'
    && content.headline2 === 'مريض راح لعيادة تانية'
    && content.paragraph === 'عيادتك بتحتاج موظفة استقبال ما بتنام، ما بتاخد إجازة، وما بتفوّت ولا مريض — بترد بلهجته العامية، بتحجزله موعد فوراً، وبتجاوبه على مدار الساعة.'
    && content.ctaPrimary === 'جرّب المحادثة الآن ←'
    && content.ctaSecondary === 'شوف كيف يشتغل'
    && JSON.stringify(content.stats) === JSON.stringify([
      { value: '24/7', label: 'متاحة دايماً' },
      { value: '<3s', label: 'سرعة الرد' },
      { value: '100%', label: 'فهم اللهجة' },
    ]);
}

function isUntouchedLegacySectionSeed(key: string, content: unknown): boolean {
  if (!isPlainObject(content)) return false;
  if (key === 'hero') return isUntouchedLegacyHeroSeed(content);
  if (key === 'features') {
    return content.title === 'مميزات بتحوّل استقبالك'
      && content.subtitle === 'كل شي عيادتك بتحتاجه بموظفة استقبال رقمية شغالة 24/7'
      && Array.isArray(content.cards)
      && (content.cards as Array<Record<string, unknown>>).map((card) => card.title).join('|')
        === 'لهجة عامية طبيعية|حجز فوري 24/7|بتعرف عيادتك بالتفصيل|خصوصية وأمان كامل|أوقات دوام واضحة لكل طبيب';
  }
  if (key === 'faq') {
    return content.title === 'أسئلة متكررة'
      && JSON.stringify(content.items) === JSON.stringify([
        { q: 'شو بيصير لو حالة طارئة؟', a: 'النظام ما بيأجل الحالات الطارئة. إذا ذكر المريض حالة طارئة (ألم حاد، تورم، نزيف...) بيتم تحويله فوراً للاتصال بالعيادة أو بالتوجيه للطوارئ، حسب الإعدادات اللي بتحددها أنت.' },
        { q: 'بقدر أوقف الاشتراك وقت ما بدي؟', a: 'نعم، الاشتراك مرن وبقدر توقفه أو تغيّره بأي وقت بدون عقوبات. بس إذا كنت ضمن عرض التأسيس، تثبيت السعر مدى الحياة بيضل ساري طالما الاشتراك مستمر.' },
        { q: 'بيانات مرضاي آمنة؟', a: 'أكيد. كل البيانات مشفّرة ومحمية، ونظام العزل بين العيادات (multi-tenant) بيضمن إن كل عيادة بتشوف بياناتها بس. ما في أي جهة تانية بتوصل لملفات مرضاك.' },
        { q: 'قديش بياخد وقت الإعداد؟', a: 'أغلب العيادات بتجهّز خلال يوم واحد. بنساعدك تحمّل خدماتك وأطباؤك وأوقاتكم، وبعدها المساعد رح يرد على مرضاك مباشرة.' },
      ]);
  }
  if (key === 'testimonials') {
    return content.title === 'شنو بيقولو الأطباء'
      && JSON.stringify(content.items) === JSON.stringify([
        { name: 'د. أحمد', text: 'من أول أسبوع صار عندي حجوزات مسائية ما كنت بتحلم فيها. المساعد بيرد وبيحجز والمريض بييجي مجهّز.', rating: 5 },
        { name: 'د. ريم', text: 'المريض بيجيني ومعه معلومات كاملة عن حالته — بيوفر عليّ وقت كثير بالفحص.', rating: 5 },
        { name: 'د. خالد', text: 'ريحت بالي من مكالمات بعد الدوام. النظام شغال وما بيغلط بالمواعيد.', rating: 5 },
      ]);
  }
  if (key === 'urgency_bar') {
    return content.text === 'عرض التأسيس — أول 100 طبيب بس بسعر ثابت مدى الحياة. باقي'
      && content.suffix === 'مكان'
      && content.cta === 'احجز مكانك'
      && Object.keys(content).length === 3;
  }
  if (key === 'colors') {
    return content.cta === '' && content.primary === '' && content.secondary === '' && Object.keys(content).length === 3;
  }
  if (key === 'seo') {
    return content.title === 'AI-Receptions — موظفة الاستقبال الرقمية لعيادتك'
      && content.description === 'موظفة استقبال رقمية بتحجز مواعيد عيادتك وترد على مرضاك 24/7 بلهجتهم. جرّبها الآن وثبّت سعر عرض التأسيس.'
      && content.og_image === '';
  }
  return false;
}

function resolveLandingSectionRow(row: LandingSectionRow): LandingSectionRow {
  const sanitizedContent = sanitizeLandingSectionContent(row.section_key, row.content);
  if (sanitizedContent !== row.content) {
    return { ...row, legacySeed: true, content: sanitizedContent };
  }
  return isUntouchedLegacySectionSeed(row.section_key, row.content)
    ? {
        ...row,
        legacySeed: true,
        content: (landingCopy as Record<string, unknown>)[SECTION_TO_COPY_KEY[row.section_key] ?? row.section_key],
      }
    : row;
}

function canonicalizeLegacyPrivacyLink(content: unknown): unknown {
  if (!isPlainObject(content) || !Array.isArray(content.cards)) return content;

  let changed = false;
  const cards = content.cards.map((card) => {
    if (!isPlainObject(card) || card.title !== 'الأمان وعزل البيانات' || card.href !== '/ask/privacy') {
      return card;
    }
    changed = true;
    return { ...card, href: '/privacy' };
  });

  return changed ? { ...content, cards } : content;
}

function deepMerge(base: unknown, override: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(override)) return override ?? base;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override)) {
    out[k] = k in base ? deepMerge(base[k], v) : v;
  }
  return out;
}

export async function getLandingPageOrder(): Promise<string[]> {
  try {
    const { data, error } = await supabaseAdmin
      .from('landing_page_order')
      .select('section_key, sort_order')
      .order('sort_order', { ascending: true });

    if (error) throw error;

    const saved = (data ?? [])
      .map((row) => String(row.section_key))
      .filter((key) => LANDING_SECTION_KEYS.includes(key as LandingSectionKey));
    const completeOrder = Array.from(new Set(saved));

    // Keep existing editor order while inserting newly supported sections
    // before their next default-order neighbor (for example, before footer).
    LANDING_SECTION_KEYS.forEach((key, index) => {
      if (completeOrder.includes(key)) return;
      const nextKey = LANDING_SECTION_KEYS.slice(index + 1).find((candidate) => completeOrder.includes(candidate));
      const insertAt = nextKey ? completeOrder.indexOf(nextKey) : -1;
      if (insertAt === -1) completeOrder.push(key);
      else completeOrder.splice(insertAt, 0, key);
    });

    return completeOrder;
  } catch {
    return [...LANDING_SECTION_KEYS];
  }
}

export async function saveLandingPageOrder(order: string[]): Promise<void> {
  const validOrder = normalizeLandingPageOrder(order, LANDING_SECTION_KEYS);

  try {
    const { error } = await supabaseAdmin
      .from('landing_page_order')
      .upsert(
        validOrder.map((key, index) => ({ section_key: key, sort_order: index })),
        { onConflict: 'section_key' }
      );

    if (error) {
      console.error('[landing_page_order] Supabase upsert failed', JSON.stringify(getLandingOrderDatabaseErrorFields(error)));
      throw new Error(describeLandingOrderDatabaseError(error));
    }
  } catch (error) {
    throw new Error(describeLandingOrderDatabaseError(error));
  }
}

export async function getAllLandingSections(): Promise<LandingSectionRow[]> {
  const { data, error } = await supabaseAdmin
    .from('landing_page_content')
    .select('id, section_key, content, updated_at, is_visible')
    .order('section_key');

  if (error) throw new Error(error.message);

  const rows = ((data ?? []) as LandingSectionRow[]).map((row) => ({
    ...resolveLandingSectionRow(row),
    is_visible: row.is_visible ?? true,
  }));
  const orderedKeys = await getLandingPageOrder();
  const orderMap = new Map(orderedKeys.map((key, index) => [key, index]));

  return rows.sort((a, b) => {
    const diff = (orderMap.get(a.section_key) ?? Number.MAX_SAFE_INTEGER) - (orderMap.get(b.section_key) ?? Number.MAX_SAFE_INTEGER);
    return diff !== 0 ? diff : a.section_key.localeCompare(b.section_key);
  });
}

export async function getLandingSection(key: string): Promise<LandingSectionRow | null> {
  const { data, error } = await supabaseAdmin
    .from('landing_page_content')
    .select('id, section_key, content, updated_at, is_visible')
    .eq('section_key', key)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? ({
    ...resolveLandingSectionRow(data as LandingSectionRow),
    is_visible: data.is_visible ?? true,
  }) : null;
}

export async function upsertLandingSection(
  key: string,
  content: unknown,
  updatedBy: string,
  isVisible = true,
): Promise<void> {
  const { error } = await supabaseAdmin.from('landing_page_content').upsert(
    {
      section_key: key,
      content: content as Record<string, unknown> | null,
      is_visible: isVisible,
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'section_key' }
  );
  if (error) throw new Error(error.message);
}

export async function getLandingPageContent(): Promise<Record<string, unknown>> {
  let merged: Record<string, unknown> = {
    ...landingCopy,
    testimonials: landingCopy.testimonials,
    seo: landingCopy.seo,
    colors: landingCopy.colors,
  };
  const cmsOverrides: string[] = [];
  const hiddenSections: string[] = [];
  try {
    const rows = await getAllLandingSections();
    for (const row of rows) {
      if (!row || typeof row.section_key !== 'string') continue;
      if (row.is_visible === false) {
        hiddenSections.push(row.section_key);
        continue;
      }
      if (row.legacySeed) continue;
      if (STATIC_COPY_LOCKED_SECTIONS.has(row.section_key)) continue;
      const copyKey = SECTION_TO_COPY_KEY[row.section_key] ?? row.section_key;
      const content = copyKey === 'features' ? canonicalizeLegacyPrivacyLink(row.content) : row.content;
      merged = deepMerge(merged, { [copyKey]: content }) as Record<string, unknown>;
      cmsOverrides.push(copyKey);
    }
  } catch {
    // DB unavailable → pure static copy (never break the landing page).
  }

  const hero = merged.hero;
  if (isPlainObject(hero) && typeof hero.image === 'string') {
    merged.hero = { ...hero, image: localStorageImageUrl(hero.image) ?? hero.image };
  }
  const seo = merged.seo;
  if (isPlainObject(seo) && typeof seo.og_image === 'string') {
    merged.seo = { ...seo, og_image: localStorageImageUrl(seo.og_image) ?? seo.og_image };
  }

  merged.__cmsOverrides = cmsOverrides;
  merged.__hiddenSections = hiddenSections;
  return merged;
}
