import { supabaseAdmin } from '@/lib/supabase/admin';
import { recordGrowthAcquisitionEvent } from '@/lib/analytics/growthAcquisitionEvents';
import { logEvent } from '@/lib/server/logging';

export type ProspectIdentityCandidate = {
  id: string;
  clinic_name: string;
  email: string | null;
  phone: string | null;
  city: string;
  country: string;
  status: string;
  metadata: Record<string, unknown> | null;
};

export type ProspectMatch = {
  prospect: ProspectIdentityCandidate;
  method: 'email' | 'phone';
};

export type ClinicProspectAcquisitionContext = {
  prospectId: string | null;
  source: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
};

function metadataRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

export function normalizeProspectEmail(email: string | null | undefined): string | null {
  const value = email?.trim().toLocaleLowerCase('en');
  return value || null;
}

export function normalizeProspectPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('970') && digits.length >= 12) return digits;
  if (digits.startsWith('972')) return `970${digits.slice(3)}`;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^0\d{8,10}$/.test(digits) && digits.startsWith('05')) return `970${digits.slice(1)}`;
  if (/^0\d{8,10}$/.test(digits)) return `970${digits.slice(1)}`;
  if (digits.length >= 8) return digits;
  return null;
}

async function listProspectCandidates(): Promise<ProspectIdentityCandidate[]> {
  const result = await supabaseAdmin
    .from('prospects')
    .select('id, clinic_name, email, phone, city, country, status, metadata')
    .limit(1000);
  if (result.error) throw new Error(`PROSPECT_LOOKUP_FAILED: ${result.error.message}`);
  return (result.data ?? []) as ProspectIdentityCandidate[];
}

export async function getClinicProspectAcquisitionContext(
  clinicId: string,
): Promise<ClinicProspectAcquisitionContext> {
  const { data, error } = await supabaseAdmin
    .from('clinics')
    .select('settings')
    .eq('id', clinicId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new Error(`CLINIC_ACQUISITION_CONTEXT_FAILED: ${error.message}`);

  const settings = metadataRecord(data?.settings);
  const growthAttribution = metadataRecord(settings.growth_attribution);
  const identity = metadataRecord(settings.prospect_identity);
  return {
    prospectId: typeof identity.prospect_id === 'string' ? identity.prospect_id : null,
    source: typeof growthAttribution.source === 'string'
      ? growthAttribution.source
      : typeof growthAttribution.last_touch_source === 'string'
        ? growthAttribution.last_touch_source
        : null,
    utmSource: typeof growthAttribution.utm_source === 'string' ? growthAttribution.utm_source : null,
    utmCampaign: typeof growthAttribution.utm_campaign === 'string' ? growthAttribution.utm_campaign : null,
    utmContent: typeof growthAttribution.utm_content === 'string' ? growthAttribution.utm_content : null,
  };
}

export async function findUniqueProspectMatch(input: {
  email?: string | null;
  phone?: string | null;
}): Promise<ProspectMatch | null> {
  const email = normalizeProspectEmail(input.email);
  const phone = normalizeProspectPhone(input.phone);
  if (!email && !phone) return null;

  const candidates = await listProspectCandidates();
  const emailMatches = email
    ? candidates.filter((row) => normalizeProspectEmail(row.email) === email)
    : [];
  const phoneMatches = phone
    ? candidates.filter((row) => normalizeProspectPhone(row.phone) === phone)
    : [];

  if (email && phone) {
    const intersection = emailMatches.filter((row) => phoneMatches.some((match) => match.id === row.id));
    if (intersection.length === 1) return { prospect: intersection[0], method: emailMatches.length === 1 ? 'email' : 'phone' };
    return null;
  }
  if (email) {
    return emailMatches.length === 1 ? { prospect: emailMatches[0], method: 'email' } : null;
  }
  return phoneMatches.length === 1 ? { prospect: phoneMatches[0], method: 'phone' } : null;
}

export async function linkProspectToClinic(input: {
  prospect: ProspectIdentityCandidate;
  method: 'email' | 'phone';
  clinicId: string;
  source?: string | null;
  utmSource?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  opportunityId?: string | null;
}): Promise<{ linked: boolean; alreadyLinked: boolean }> {
  const metadata = metadataRecord(input.prospect.metadata);
  const existingClinicId = typeof metadata.clinic_id === 'string' ? metadata.clinic_id : null;
  if (existingClinicId && existingClinicId !== input.clinicId) {
    return { linked: false, alreadyLinked: false };
  }

  const now = new Date().toISOString();
  const updatedMetadata = {
    ...metadata,
    clinic_id: input.clinicId,
    matched_at: typeof metadata.matched_at === 'string' ? metadata.matched_at : now,
    match_method: typeof metadata.match_method === 'string' ? metadata.match_method : input.method,
    conversion_status: 'registered',
    ...(typeof metadata.first_touch_source !== 'string' && input.source
      ? { first_touch_source: input.source }
      : {}),
  };

  const { error: prospectError } = await supabaseAdmin
    .from('prospects')
    .update({
      status: 'converted',
      metadata: updatedMetadata,
    })
    .eq('id', input.prospect.id);
  if (prospectError) throw new Error(`PROSPECT_LINK_FAILED: ${prospectError.message}`);

  const { data: clinic, error: clinicError } = await supabaseAdmin
    .from('clinics')
    .select('id, settings')
    .eq('id', input.clinicId)
    .is('deleted_at', null)
    .maybeSingle();
  if (clinicError) throw new Error(`CLINIC_LINK_LOOKUP_FAILED: ${clinicError.message}`);
  if (!clinic) return { linked: false, alreadyLinked: false };

  const settings = metadataRecord(clinic.settings);
  const growthAttribution = metadataRecord(settings.growth_attribution);
  const currentIdentity = metadataRecord(settings.prospect_identity);
  const nextSettings = {
    ...settings,
    growth_attribution: {
      ...growthAttribution,
      ...(typeof growthAttribution.first_touch_source !== 'string' && input.source
        ? { first_touch_source: input.source, first_touch_at: now }
        : {}),
      ...(input.utmSource ? { utm_source: input.utmSource } : {}),
      ...(input.utmCampaign ? { utm_campaign: input.utmCampaign } : {}),
      ...(input.utmContent ? { utm_content: input.utmContent } : {}),
      last_touch_source: input.source ?? growthAttribution.last_touch_source ?? null,
      last_touch_at: now,
    },
    prospect_identity: {
      ...currentIdentity,
      prospect_id: input.prospect.id,
      match_method: input.method,
      matched_at: typeof currentIdentity.matched_at === 'string' ? currentIdentity.matched_at : now,
      ...(input.opportunityId ? { opportunity_id: input.opportunityId } : {}),
    },
  };

  const { error: settingsError } = await supabaseAdmin
    .from('clinics')
    .update({ settings: nextSettings })
    .eq('id', input.clinicId);
  if (settingsError) throw new Error(`CLINIC_LINK_FAILED: ${settingsError.message}`);

  await recordGrowthAcquisitionEvent({
    type: 'commercial_visit',
    sourceKey: `prospect_converted:${input.prospect.id}:${input.clinicId}`,
    prospectId: input.prospect.id,
    opportunityId: input.opportunityId ?? undefined,
    source: input.source ?? undefined,
    utmSource: input.utmSource,
    utmCampaign: input.utmCampaign,
    utmContent: input.utmContent,
    metadata: { stage: 'prospect_converted', clinic_id: input.clinicId, match_method: input.method },
  });

  logEvent('prospect_clinic_linked', {
    prospect_id: input.prospect.id,
    clinic_id: input.clinicId,
    match_method: input.method,
  });
  return { linked: true, alreadyLinked: existingClinicId === input.clinicId };
}
