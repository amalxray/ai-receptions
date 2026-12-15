import { describe, it, expect } from 'vitest';
import { buildClinicSchema } from '@/lib/services/doctorJsonLd';

describe('Advanced schema allow-list', () => {
  it('uses the centralized country currency for Saudi service offers', () => {
    const schema = buildClinicSchema({
      name: 'عيادة الرياض',
      pageUrl: 'https://example.com/riyadh',
      country: 'sa',
      city: 'الرياض',
      services: [{ name: 'كشف', price: 250 }],
    });
    const address = schema.address as Record<string, unknown>;
    const offers = schema.makesOffer as Array<Record<string, unknown>>;
    const itemOffered = offers[0].itemOffered as Record<string, unknown>;
    const serviceOffer = itemOffered.offers as Record<string, unknown>;
    expect(address.addressCountry).toBe('SA');
    expect(schema.areaServed).toEqual({ '@type': 'AdministrativeArea', name: 'السعودية' });
    expect(serviceOffer.priceCurrency).toBe('SAR');
  });

  it('keeps public social links and excludes private email values from sameAs', () => {
    const schema = buildClinicSchema({
      name: 'Demo Dental Clinic',
      pageUrl: 'https://example.com/c/demo-dental-clinic',
      description: 'Dental care for families',
      socialLinks: {
        website: 'https://example.com',
        instagram: 'https://instagram.com/demo-dental',
        email: 'private@demo.com',
        whatsapp: 'https://wa.me/123456789',
      },
    });

    expect(schema.sameAs).toEqual([
      'https://example.com',
      'https://instagram.com/demo-dental',
      'https://wa.me/123456789',
    ]);
    expect(String(schema.sameAs ?? '')).not.toContain('private@demo.com');
  });
});
