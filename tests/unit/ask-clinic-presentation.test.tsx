import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import TestimonialsSection from '@/components/ask/TestimonialsSection';
import {
  displayAskClinicName,
  extractClinicNameFromWelcomeTicker,
  readPublicProfileLogo,
  dedupeAskTestimonials,
} from '@/lib/services/askClinicPresentation';

describe('readPublicProfileLogo', () => {
  it('reads settings.public_profile.logo when it is an http(s) URL', () => {
    expect(readPublicProfileLogo({ public_profile: { logo: 'https://x.supabase.co/logo.jpg' } })).toBe('https://x.supabase.co/logo.jpg');
  });
  it('returns null for missing / non-URL / non-string logos', () => {
    expect(readPublicProfileLogo({ public_profile: {} })).toBeNull();
    expect(readPublicProfileLogo({ public_profile: { logo: 'not-a-url' } })).toBeNull();
    expect(readPublicProfileLogo({})).toBeNull();
    expect(readPublicProfileLogo(null)).toBeNull();
  });
});

describe('/ask presentation safeguards', () => {
  it('shows real names verbatim but masks pure technical slugs with activity labels', () => {
    // Real hyphenated brand name → shown as-is (regression: was wrongly masked).
    expect(displayAskClinicName('Amal X-Ray Center', 'imaging_center')).toBe('Amal X-Ray Center');
    // Pure lowercase slugs → masked placeholder.
    expect(displayAskClinicName('amal-x-ray-center', 'imaging_center')).toBe('مركز طبي');
    expect(displayAskClinicName('ahmad-clinic', 'clinic')).toBe('عيادة الأسنان');
    expect(displayAskClinicName('hala-clinic', 'clinic')).toBe('عيادة الأسنان');
    expect(displayAskClinicName('hala-clinic', 'clinic', 'Dental clinic')).toBe('Dental clinic');
    // Arabic names always shown.
    expect(displayAskClinicName('مركز أمل للتصوير', 'imaging_center')).toBe('مركز أمل للتصوير');
  });

  it('extracts the localized clinic name from the public welcome ticker', () => {
    expect(extractClinicNameFromWelcomeTicker(
      'مرحبا بكم في عيادة حلا لجراحة وطب الاسنان',
      'ar'
    )).toBe('عيادة حلا لجراحة وطب الاسنان');
    expect(extractClinicNameFromWelcomeTicker(
      'Welcome to Hala Clinic for Dental Medicine and Surgery',
      'en'
    )).toBe('Hala Clinic for Dental Medicine and Surgery');
    expect(extractClinicNameFromWelcomeTicker('An unrelated announcement', 'en')).toBeNull();
  });

  it('keeps only the first testimonial for a repeated author or repeated content', () => {
    const testimonials = [
      { patient_name: 'سارة', content: 'تجربة ممتازة', id: '1' },
      { patient_name: ' سارة ', content: 'تعليق مختلف', id: '2' },
      { patient_name: 'محمد', content: ' تجربة   ممتازة ', id: '3' },
      { patient_name: 'ليلى', content: 'تعليق آخر', id: '4' },
    ];
    expect(dedupeAskTestimonials(testimonials).map((item) => item.id)).toEqual(['1', '4']);
  });

  it('does not repeat a small deduplicated testimonial set in the marquee', () => {
    const html = renderToStaticMarkup(
      React.createElement(TestimonialsSection, {
        testimonials: [
          { id: '1', patient_name: 'سارة', content: 'تجربة أولى', rating: 5 },
          { id: '2', patient_name: 'سارة', content: 'تجربة مكررة', rating: 5 },
        ],
      })
    );
    expect(html.match(/تجربة أولى/g)).toHaveLength(1);
    expect(html).not.toContain('تجربة مكررة');
  });
});