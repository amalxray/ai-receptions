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
};

export async function recordGrowthAcquisitionEvent(input: GrowthAcquisitionEventInput): Promise<boolean> {
  try {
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
