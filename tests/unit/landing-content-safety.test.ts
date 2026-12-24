import { describe, expect, it } from 'vitest';
import { landingCopy } from '@/lib/landing/landing-copy';
import { sanitizeLandingSectionContent } from '@/lib/landing/sanitizeLandingContent';

describe('saved landing content safety', () => {
  it('replaces unsupported hero metrics and absolute promises while preserving the saved image', () => {
    const result = sanitizeLandingSectionContent('hero', {
      headline1: 'كل مكالمة ما ردّيت عليها',
      headline2: 'مريض راح لعيادة تانية',
      paragraph: 'بتحجزله موعد فوراً وما بتفوّت ولا مريض.',
      description: 'مساعد استقبال عيادتك.',
      ctaPrimary: 'جرّب المحادثة الآن',
      ctaPrimaryHref: '/register',
      stats: [
        { value: '<3s', label: 'سرعة الرد' },
        { value: '100%', label: 'فهم اللهجة' },
      ],
      image: '/custom-hero.webp',
    });

    expect(result).toMatchObject({
      headline1: landingCopy.hero.headline1,
      paragraph: landingCopy.hero.paragraph,
      description: landingCopy.hero.description,
      ctaPrimary: landingCopy.hero.ctaPrimary,
      ctaPrimaryHref: '/register',
      stats: landingCopy.hero.stats,
      image: '/custom-hero.webp',
    });
  });

  it('replaces saved FAQ and metadata claims about guaranteed setup, privacy, and lifetime pricing', () => {
    const faq = sanitizeLandingSectionContent('faq', {
      title: 'أسئلة متكررة',
      items: [{ q: 'السعر؟', a: 'يثبت السعر مدى الحياة.' }],
    });
    const seo = sanitizeLandingSectionContent('seo', {
      title: 'موظفة استقبال رقمية',
      description: 'جرّب الآن وثبّت سعر عرض التأسيس.',
      og_image: '/custom-og.png',
    });

    expect(faq).toEqual(landingCopy.faq);
    expect(seo).toMatchObject({
      title: landingCopy.seo.title,
      description: landingCopy.seo.description,
      og_image: '/custom-og.png',
    });
  });

  it('removes the known unverified testimonials and founding-seat urgency copy', () => {
    const testimonials = sanitizeLandingSectionContent('testimonials', {
      title: 'شو بيقولو الأطباء',
      items: [
        { name: 'د. أحمد', text: 'من أول أسبوع صار عندي حجوزات مسائية ما كنت بتحلم فيها. المساعد بيرد وبيحجز والمريض بييجي مجهّز.' },
        { name: 'د. ريم', text: 'المريض بيجيني ومعه معلومات كاملة عن حالته — بيوفر عليّ وقت كثير بالفحص.' },
        { name: 'د. خالد', text: 'ريحت بالي من مكالمات بعد الدوام. النظام شغال وما بيغلط بالمواعيد.' },
      ],
    });
    const urgency = sanitizeLandingSectionContent('urgency_bar', {
      text: 'عرض التأسيس — أول 100 طبيب بس بسعر ثابت مدى الحياة. باقي',
      suffix: 'مكان',
      cta: 'احجز مكانك',
    });

    expect(testimonials).toEqual(landingCopy.testimonials);
    expect(urgency).toMatchObject({
      text: landingCopy.urgencyBar.text,
      suffix: '',
      cta: landingCopy.urgencyBar.cta,
      tickerSpeed: 'off',
    });
  });

  it('preserves CMS copy that does not contain the known unsupported claims', () => {
    const content = {
      headline1: 'استقبل استفسارات المرضى عبر المحادثة',
      stats: [{ value: '24/7', label: 'محادثة الموقع' }],
    };

    expect(sanitizeLandingSectionContent('hero', content)).toBe(content);
  });
});
