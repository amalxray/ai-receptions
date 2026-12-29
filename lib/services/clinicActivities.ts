import { supabaseAdmin } from '@/lib/supabase/admin';
import { resolveEnabledActivities, type ActivityType } from '@/lib/services/activityTypes';

/** Call only after the request has passed its clinic membership authorization. */
export async function getClinicEnabledActivities(clinicId: string): Promise<ActivityType[]> {
  const { data, error } = await supabaseAdmin
    .from('clinics')
    .select('activity_type,enabled_activities')
    .eq('id', clinicId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new Error('CLINIC_ACTIVITY_LOOKUP_FAILED');
  if (!data) throw new Error('CLINIC_NOT_FOUND');
  return resolveEnabledActivities(data.enabled_activities, data.activity_type);
}

export async function clinicHasActivity(clinicId: string, activity: ActivityType): Promise<boolean> {
  return (await getClinicEnabledActivities(clinicId)).includes(activity);
}
