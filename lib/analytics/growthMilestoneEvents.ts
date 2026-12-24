import { v5 as uuidv5 } from 'uuid';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';

export type GrowthMilestoneEventType =
  | 'clinic_registered'
  | 'clinic_setup_completed'
  | 'ai_reception_enabled'
  | 'first_patient_conversation'
  | 'first_booking_created';

export type GrowthMilestoneAttribution = {
  source?: string | null;
  utmSource?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
};

const GROWTH_MILESTONE_NAMESPACE = 'eb92711b-f2c3-5ed2-9f97-1214f8b03592';

async function readRegistrationAttribution(clinicId: string): Promise<GrowthMilestoneAttribution | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from('growth_acquisition_events')
      .select('source, utm_source, utm_campaign, utm_content')
      .eq('source_key', `registration_completed:${clinicId}`)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      source: data.source,
      utmSource: data.utm_source,
      utmCampaign: data.utm_campaign,
      utmContent: data.utm_content,
    };
  } catch (error) {
    logEvent('growth_milestone_attribution_read_failed', {
      clinic_id: clinicId,
      error: error instanceof Error ? error.message : 'Unknown error',
    }, 'warn');
    return null;
  }
}

/**
 * Writes one clinic milestone to the existing ai_events table. The deterministic
 * primary key makes retries and concurrent requests idempotent without schema changes.
 */
export async function recordGrowthMilestoneEvent(input: {
  clinicId: string;
  eventType: GrowthMilestoneEventType;
  attribution?: GrowthMilestoneAttribution | null;
}): Promise<boolean> {
  const attribution = input.attribution ?? await readRegistrationAttribution(input.clinicId);
  const payload = {
    ...(attribution?.source ? { source: attribution.source } : {}),
    ...(attribution?.utmSource ? { utm_source: attribution.utmSource } : {}),
    ...(attribution?.utmCampaign ? { utm_campaign: attribution.utmCampaign } : {}),
    ...(attribution?.utmContent ? { utm_content: attribution.utmContent } : {}),
  };
  const id = uuidv5(`${input.clinicId}:${input.eventType}`, GROWTH_MILESTONE_NAMESPACE);

  try {
    const { error } = await supabaseAdmin.from('ai_events').upsert({
      id,
      clinic_id: input.clinicId,
      event_type: input.eventType,
      payload,
    }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
    return true;
  } catch (error) {
    logEvent('growth_milestone_event_write_failed', {
      clinic_id: input.clinicId,
      event_type: input.eventType,
      error: error instanceof Error ? error.message : 'Unknown error',
    }, 'warn');
    return false;
  }
}
