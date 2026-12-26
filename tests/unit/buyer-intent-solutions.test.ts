import { describe, expect, it } from 'vitest';
import {
  BUYER_INTENT_SOLUTIONS,
  buyerIntentHref,
} from '@/lib/marketing/buyerIntentSolutions';
import { landingCopy } from '@/lib/landing/landing-copy';

describe('buyer-intent solution pages', () => {
  it('links the main navigation to clinic-owner solutions and uses commercial SEO metadata', () => {
    expect(landingCopy.nav.links).toContainEqual({
      label: 'حلول لعيادات الأسنان',
      href: '/solutions',
    });
    expect(landingCopy.seo.title).toContain('عيادات الأسنان');
    expect(landingCopy.seo.description).toContain('استفسارات المرضى');
  });

  it('defines distinct, populated solution pages with grounded FAQs', () => {
    const slugs = BUYER_INTENT_SOLUTIONS.map(({ slug }) => slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).toEqual(['after-hours-reception', 'dental-appointment-booking']);

    for (const solution of BUYER_INTENT_SOLUTIONS) {
      expect(solution.title.trim()).not.toBe('');
      expect(solution.description.length).toBeGreaterThan(50);
      expect(solution.capabilities.length).toBeGreaterThan(0);
      expect(solution.faqs.length).toBeGreaterThanOrEqual(3);
    }

    const afterHours = BUYER_INTENT_SOLUTIONS[0];
    expect(afterHours.setupNote).toContain('لا يشمل استقبال المكالمات الهاتفية');
    expect(afterHours.setupNote).toContain('لا نفترض تفعيل قناة WhatsApp لكل عيادة');
    expect(afterHours.intro).toContain('محادثة الويب');
    expect(afterHours.intro).toContain('وفق الخدمات والأوقات');
    expect(afterHours.faqs[2].answer).toContain('تأكيد نهائي');
    expect(afterHours.faqs[2].answer).toContain('يمنع تعارض');

    const booking = BUYER_INTENT_SOLUTIONS[1];
    expect(booking.setupNote).toContain('لا تدّعي هذه الصفحة مزامنة تقويم خارجي');
    expect(booking.description).toContain('طلبات المواعيد');
    expect(booking.description).not.toContain('على مدار الساعة');
    expect(booking.description).toContain('تعارض المواعيد');
    expect(booking.faqs[0].answer).toContain('تأكيد نهائي');
  });

  it('uses the existing registration and lead-form destinations with non-personal attribution', () => {
    expect(buyerIntentHref('after-hours-reception', 'register')).toBe(
      '/register?source=buyer_intent&utm_content=after-hours-reception',
    );
    expect(buyerIntentHref('dental-appointment-booking', 'lead')).toBe(
      '/?source=buyer_intent&utm_content=dental-appointment-booking#founding',
    );
  });
});
