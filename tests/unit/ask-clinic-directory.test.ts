import { describe, expect, it } from 'vitest';
import { filterEligibleAskClinics } from '@/lib/services/askClinicDirectory';

describe('public /ask clinic directory eligibility', () => {
  it('only surfaces explicitly eligible clinics before applying featured ordering and the limit', () => {
    const clinics = [
      { slug: 'private-clinic', name: 'Private' },
      { slug: 'amal-x-ray-center', name: 'Featured' },
      { slug: 'public-clinic', name: 'Public' },
    ];

    expect(filterEligibleAskClinics(clinics, ['amal-x-ray-center', 'public-clinic'], 1)).toEqual([
      { slug: 'amal-x-ray-center', name: 'Featured' },
    ]);
  });
});
