import {
  ProspectEnrichmentError,
  researchClinic,
  type ProspectResearchInput,
} from './researchAgent';

export { ProspectEnrichmentError };
export type ProspectEnrichmentInput = ProspectResearchInput;

export type ProspectEnrichment = {
  phone: string | null;
  email: string | null;
  website: string | null;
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
    sourceUrl: result.source,
    confidence: result.confidence,
  };
}
