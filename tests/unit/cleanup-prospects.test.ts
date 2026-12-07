import { describe, expect, it } from 'vitest';
import { classifyProspect } from '../../scripts/cleanup-prospects.mjs';

describe('prospect cleanup classification', () => {
  it('keeps records with dental names or recognized metadata categories', () => {
    expect(classifyProspect({ clinic_name: 'Al Noor Dental Clinic' })).toBe('dental');
    expect(classifyProspect({
      clinic_name: 'Al Noor Clinic',
      metadata: { categories: ['healthcare.dentist'] },
    })).toBe('dental');
    expect(classifyProspect({
      clinic_name: 'Al Noor Clinic',
      metadata: { tags: { 'foursquare:categories': '4bf58dd8d48988d178941735' } },
    })).toBe('dental');
  });

  it('marks explicit non-dental specialties for archival but keeps uncertain conflicts for review', () => {
    expect(classifyProspect({ clinic_name: 'Amman Ophthalmology Center' })).toBe('non_dental');
    expect(classifyProspect({ clinic_name: 'Al Amal Clinic' })).toBe('review');
    expect(classifyProspect({
      clinic_name: 'Dental Eye Center',
      metadata: { categories: ['healthcare.dentist'] },
    })).toBe('review');
  });
});
