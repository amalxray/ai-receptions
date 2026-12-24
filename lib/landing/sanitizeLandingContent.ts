import { landingCopy } from '@/lib/landing/landing-copy';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const UNSUPPORTED_HERO_METRIC = /^(?:<\s*3\s*s|100\s*%)$/i;
const UNSUPPORTED_HERO_CLAIM =
  /كل مكالمة ما ردّيت عليها|مريض راح لعيادة تانية|موظفة استقبال ما بتنام|ما بتاخد إجازة|ما بتفوّت ولا مريض|بتحجزله موعد فوراً/i;
const UNSUPPORTED_FAQ_CLAIM =
  /(?:تثبيت|يثبت) السعر.{0,20}مدى الحياة|أغلب العيادات بتجهّز خلال يوم واحد|كل البيانات مشفّرة|ما في أي جهة تانية بتوصل|بيتم تحويله فوراً/i;
const FOUNDING_PROMISE = /عرض التأسيس|(?:تثبيت|يثبت) السعر|ثبّت سعر|سعر ثابت مدى الحياة|أول 100 مشترك/i;

const LEGACY_TESTIMONIAL_QUOTES = [
  'من أول أسبوع صار عندي حجوزات مسائية ما كنت بتحلم فيها. المساعد بيرد وبيحجز والمريض بييجي مجهّز.',
  'المريض بيجيني ومعه معلومات كاملة عن حالته — بيوفر عليّ وقت كثير بالفحص.',
  'ريحت بالي من مكالمات بعد الدوام. النظام شغال وما بيغلط بالمواعيد.',
];

export function sanitizeLandingSectionContent(sectionKey: string, value: unknown): unknown {
  if (!isRecord(value)) return value;

  if (sectionKey === 'hero') {
    const stats = Array.isArray(value.stats) ? value.stats : [];
    const hasUnsupportedMetric = stats.some((stat) =>
      isRecord(stat) && typeof stat.value === 'string' && UNSUPPORTED_HERO_METRIC.test(stat.value.trim()),
    );
    const heroText = [value.headline1, value.headline2, value.paragraph, value.description]
      .filter((text): text is string => typeof text === 'string')
      .join(' ');

    if (hasUnsupportedMetric || UNSUPPORTED_HERO_CLAIM.test(heroText)) {
      return {
        ...value,
        headline1: landingCopy.hero.headline1,
        headline2: landingCopy.hero.headline2,
        paragraph: landingCopy.hero.paragraph,
        description: landingCopy.hero.description,
        ctaPrimary: landingCopy.hero.ctaPrimary,
        ctaPrimaryHref: landingCopy.hero.ctaPrimaryHref,
        ctaSecondary: landingCopy.hero.ctaSecondary,
        ctaSecondaryHref: landingCopy.hero.ctaSecondaryHref,
        stats: landingCopy.hero.stats,
      };
    }
  }

  if (sectionKey === 'faq') {
    const answers = Array.isArray(value.items)
      ? value.items.map((item) => isRecord(item) && typeof item.a === 'string' ? item.a : '').join(' ')
      : '';
    if (UNSUPPORTED_FAQ_CLAIM.test(answers)) return landingCopy.faq;
  }

  if (sectionKey === 'seo') {
    const seoText = `${typeof value.title === 'string' ? value.title : ''} ${typeof value.description === 'string' ? value.description : ''}`;
    if (FOUNDING_PROMISE.test(seoText)) {
      return {
        ...value,
        title: landingCopy.seo.title,
        description: landingCopy.seo.description,
      };
    }
  }

  if (sectionKey === 'urgency_bar') {
    const urgencyText = `${typeof value.text === 'string' ? value.text : ''} ${typeof value.cta === 'string' ? value.cta : ''}`;
    if (FOUNDING_PROMISE.test(urgencyText)) {
      return {
        ...value,
        text: landingCopy.urgencyBar.text,
        suffix: landingCopy.urgencyBar.suffix,
        cta: landingCopy.urgencyBar.cta,
        tickerSpeed: landingCopy.urgencyBar.tickerSpeed,
      };
    }
  }

  if (sectionKey === 'testimonials' && Array.isArray(value.items)) {
    const visibleQuotes = value.items
      .filter(isRecord)
      .map((item) => item.text)
      .filter((text): text is string => typeof text === 'string');
    if (LEGACY_TESTIMONIAL_QUOTES.every((quote) => visibleQuotes.includes(quote))) {
      return landingCopy.testimonials;
    }
  }

  return value;
}
