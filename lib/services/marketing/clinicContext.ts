import { retrieveContext } from '@/lib/ai/contextRetrieval';
import {
  keywordSearchKnowledgeBase,
} from '@/lib/services/knowledge/retrieval';
import { supabaseAdmin } from '@/lib/supabase/admin';

const MAX_SERVICE_COUNT = 20;
const MAX_SERVICE_DESCRIPTION_LENGTH = 600;
const MAX_KNOWLEDGE_SNIPPETS = 8;
const MAX_KNOWLEDGE_SNIPPET_LENGTH = 1200;

export interface ClinicMarketingContext {
  clinic: {
    name: string;
    location: string | null;
  };
  services: Array<{
    name: string;
    description: string | null;
    publicPricing?: {
      pricingType: string | null;
      price: string | null;
      minimum: string | null;
      maximum: string | null;
    };
  }>;
  knowledge: string[];
}

function text(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function numberValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function shekelAmount(value: unknown): string | null {
  const amount = numberValue(value);
  return amount === null ? null : `${amount} ₪`;
}

function uniqueKnowledge(snippets: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const snippet of snippets) {
    const normalized = snippet?.trim();
    if (!normalized) continue;

    const content = normalized.slice(0, MAX_KNOWLEDGE_SNIPPET_LENGTH);
    const key = content.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(content);
    if (result.length >= MAX_KNOWLEDGE_SNIPPETS) break;
  }

  return result;
}

/** Loads only public clinic profile, active services, and clinic knowledge. */
export async function getClinicMarketingContext(
  clinicId: string,
  query: string,
): Promise<ClinicMarketingContext> {
  if (!clinicId.trim()) throw new Error('clinicId must not be empty');
  if (!query.trim()) throw new Error('query must not be empty');

  const [
    { data: clinic, error: clinicError },
    { data: services, error: servicesError },
    retrievedContext,
    knowledgeBaseResults,
  ] = await Promise.all([
    supabaseAdmin
      .from('clinics')
      .select('name, city, area, address_detail, address, country')
      .eq('id', clinicId)
      .maybeSingle(),
    supabaseAdmin
      .from('clinic_services')
      .select('name, description, pricing_type, price, price_min, price_max, price_visible_to_patients')
      .eq('clinic_id', clinicId)
      .eq('active', true)
      .is('deleted_at', null)
      .order('name', { ascending: true })
      .limit(MAX_SERVICE_COUNT),
    retrieveContext(clinicId, query, 5, 1200),
    keywordSearchKnowledgeBase(clinicId, query, { topK: 5 }),
  ]);

  if (clinicError) {
    throw new Error(`Failed to load clinic marketing profile: ${clinicError.message}`);
  }
  if (servicesError) {
    throw new Error(`Failed to load clinic marketing services: ${servicesError.message}`);
  }

  const clinicName = text(clinic?.name, 200);
  if (!clinicName) throw new Error('Clinic marketing profile was not found');

  const location = [
    text(clinic.city, 120),
    text(clinic.area, 120),
    text(clinic.address_detail, 300) ?? text(clinic.address, 300),
    text(clinic.country, 80),
  ].filter((part): part is string => part !== null).join('، ');

  const clinicServices = (services ?? []).flatMap((service) => {
    const name = text(service.name, 200);
    if (!name) return [];

    const description = text(service.description, MAX_SERVICE_DESCRIPTION_LENGTH);
    const publicPricing = service.price_visible_to_patients === true
      ? {
          pricingType: text(service.pricing_type, 60),
          price: shekelAmount(service.price),
          minimum: shekelAmount(service.price_min),
          maximum: shekelAmount(service.price_max),
        }
      : undefined;

    return [{
      name,
      description,
      ...(publicPricing ? { publicPricing } : {}),
    }];
  });

  const knowledge = uniqueKnowledge([
    ...retrievedContext.chunks.map((chunk) => chunk.content),
    ...knowledgeBaseResults.map((result) => {
      const title = text(result.title, 200);
      const content = text(result.content, MAX_KNOWLEDGE_SNIPPET_LENGTH);
      return [title, content].filter((part): part is string => part !== null).join('\n');
    }),
  ]);

  return {
    clinic: {
      name: clinicName,
      location: location || null,
    },
    services: clinicServices,
    knowledge,
  };
}
