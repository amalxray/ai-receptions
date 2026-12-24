import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';

export type GrowthAcquisitionEventType =
  | 'commercial_visit'
  | 'lead_request'
  | 'registration_started'
  | 'registration_completed'
  | 'trial_started'
  | 'trial_ended'
  | 'paid_subscription';

export type GrowthAcquisitionEventInput = {
  type: GrowthAcquisitionEventType;
  sourceKey: string;
  country?: string;
  source?: string;
  utmSource?: string;
  utmCampaign?: string;
  utmContent?: string;
  sessionId?: string;
  prospectId?: string;
  opportunityId?: string;
  metadata?: Record<string, unknown>;
};

const AMAL_X_RAY_CENTER_PROSPECT_NAME = 'مركز أمل';
const AMAL_X_RAY_CENTER_SLUG = 'amal-x-ray-center';

async function isAmalProspect(prospectId?: string): Promise<boolean> {
  if (!prospectId) return false;
  try {
    const { data, error } = await supabaseAdmin
      .from('prospects')
      .select('clinic_name, website')
      .eq('id', prospectId)
      .maybeSingle();
    if (error) {
      logEvent('growth_acquisition_prospect_filter_failed', {
        prospect_id: prospectId,
        error: error.message,
      }, 'warn');
      return false;
    }
    const clinicName = typeof data?.clinic_name === 'string' ? data.clinic_name : '';
    const website = typeof data?.website === 'string' ? data.website : '';
    return clinicName.includes(AMAL_X_RAY_CENTER_PROSPECT_NAME)
      || website.toLocaleLowerCase('en').includes(AMAL_X_RAY_CENTER_SLUG);
  } catch (error) {
    logEvent('growth_acquisition_prospect_filter_failed', {
      prospect_id: prospectId,
      error: error instanceof Error ? error.message : 'Unknown error',
    }, 'warn');
    return false;
  }
}

export async function recordGrowthAcquisitionEvent(input: GrowthAcquisitionEventInput): Promise<boolean> {
  try {
    if (await isAmalProspect(input.prospectId)) {
      logEvent('growth_acquisition_event_excluded', {
        event_type: input.type,
        prospect_id: input.prospectId,
        reason: 'amal_prospect',
      });
      return true;
    }
    const { error } = await supabaseAdmin
      .from('growth_acquisition_events')
      .upsert({
        source_key: input.sourceKey,
        opportunity_id: input.opportunityId ?? null,
        prospect_id: input.prospectId ?? null,
        event_type: input.type,
        country: input.country ?? null,
        source: input.source ?? null,
        utm_source: input.utmSource ?? null,
        utm_campaign: input.utmCampaign ?? null,
        utm_content: input.utmContent ?? null,
        session_id: input.sessionId ?? null,
        metadata: input.metadata ?? {},
        event_at: new Date().toISOString(),
      }, { onConflict: 'source_key', ignoreDuplicates: true });
    if (error) {
      logEvent('growth_acquisition_event_write_failed', { event_type: input.type, error: error.message }, 'warn');
      return false;
    }
    return true;
  } catch (error) {
    logEvent('growth_acquisition_event_write_failed', {
      event_type: input.type,
      error: error instanceof Error ? error.message : 'Unknown error',
    }, 'warn');
    return false;
  }
}
