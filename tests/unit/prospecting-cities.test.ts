import { describe, expect, it } from 'vitest';

import { COUNTRY_CITIES } from '@/lib/services/prospecting/cities';

const ARAB_COUNTRY_CODES = [
  'PS', 'JO', 'SA', 'AE', 'EG', 'IQ', 'SY', 'LB', 'LY', 'TN', 'DZ',
  'MA', 'SD', 'YE', 'KW', 'QA', 'BH', 'OM', 'MR', 'SO', 'DJ', 'KM',
] as const;

describe('OpenStreetMap prospecting countries', () => {
  it('includes exactly 22 Arab countries with cities and preserves the original four', () => {
    expect(ARAB_COUNTRY_CODES).toHaveLength(22);
    expect(Object.keys(COUNTRY_CITIES)).toEqual(expect.arrayContaining(Array.from(ARAB_COUNTRY_CODES)));
    expect(Object.keys(COUNTRY_CITIES)).toHaveLength(22);

    for (const code of ARAB_COUNTRY_CODES) {
      expect(COUNTRY_CITIES[code].name_ar).toBeTruthy();
      expect(COUNTRY_CITIES[code].cities.length).toBeGreaterThan(0);
    }

    const cityNames = Object.values(COUNTRY_CITIES).flatMap(({ cities }) => cities.map(({ ar }) => ar));
    expect(cityNames).toEqual(expect.arrayContaining([
      'القدس',
      'عمّان',
      'الرياض',
      'أبوظبي',
      'القاهرة',
      'الدوحة',
      'مدينة الكويت',
      'المنامة',
      'مسقط',
      'صنعاء',
      'بغداد',
      'دمشق',
      'بيروت',
      'طرابلس',
      'تونس',
      'الجزائر',
      'الدار البيضاء',
      'الخرطوم',
      'نواكشوط',
      'مقديشو',
      'مدينة جيبوتي',
      'موروني',
    ]));

    expect(COUNTRY_CITIES.PS.cities[0].ar).toBe('نابلس');
    expect(COUNTRY_CITIES.JO.cities[0].en).toBe('Amman');
    expect(COUNTRY_CITIES.SA.cities[0].en).toBe('Riyadh');
    expect(COUNTRY_CITIES.AE.cities[0].en).toBe('Dubai');
  });
});
