import {
  ProspectEnrichmentError,
  researchClinic,
  type ProspectResearchInput,
  type PhoneValidationReview,
} from './researchAgent';

export { ProspectEnrichmentError };
export type ProspectEnrichmentInput = ProspectResearchInput;

export type ProspectEnrichment = {
  phone: string | null;
  email: string | null;
  website: string | null;
  phoneReview?: PhoneValidationReview;
  sourceUrl: string;
  confidence: number;
};

export async function enrichProspect(
  prospect: ProspectEnrichmentInput,
): Promise<ProspectEnrichment | null> {
  const result = await researchClinic(prospect);
  if (!result) return null;

  return {
    phone: result.phone ?? null,
    email: result.email ?? null,
    website: result.website ?? null,
    ...(result.phoneReview ? { phoneReview: result.phoneReview } : {}),
    sourceUrl: result.source,
    confidence: result.confidence,
  };
}
