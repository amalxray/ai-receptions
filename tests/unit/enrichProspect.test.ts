import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  researchClinic: vi.fn(),
}));

vi.mock('@/lib/services/prospecting/researchAgent', () => ({
  researchClinic: mocks.researchClinic,
  ProspectEnrichmentError: class ProspectEnrichmentError extends Error {},
}));

import { enrichProspect } from '@/lib/services/prospecting/enrichProspect';

describe('enrichProspect', () => {
  beforeEach(() => {
    mocks.researchClinic.mockReset();
  });

  it('adapts research results to the existing enrichment API shape', async () => {
    mocks.researchClinic.mockResolvedValue({
      phone: '+20 10 0691 3000',
      email: 'info@smile.example.com',
      website: 'https://smile.example.com',
      source: 'https://smile.example.com/contact',
      confidence: 0.9,
    });

    await expect(enrichProspect({
      clinic_name: 'Smile Dental',
      city: 'Nablus',
      country: 'PS',
    })).resolves.toEqual({
      phone: '+20 10 0691 3000',
      email: 'info@smile.example.com',
      website: 'https://smile.example.com',
      sourceUrl: 'https://smile.example.com/contact',
      confidence: 0.9,
    });
  });

  it('returns null when the research agent finds no contact data', async () => {
    mocks.researchClinic.mockResolvedValue(null);

    await expect(enrichProspect({ clinic_name: 'Unknown', city: 'Nablus' })).resolves.toBeNull();
  });

});
