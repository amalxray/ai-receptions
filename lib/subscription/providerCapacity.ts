import { supabaseAdmin } from '@/lib/supabase/admin';
import { featureGateForClinic } from './featureGateServer';
import { getEffectiveLimit } from './entitlements';

export async function checkProviderCapacity(
  clinicId: string,
  excludeProviderId?: string
): Promise<{ allowed: boolean; limit: number | null; used: number; unavailable: boolean }> {
  const unlimitedDoctors = await featureGateForClinic(clinicId, 'unlimited_doctors');
  if (unlimitedDoctors.reason === 'override_unavailable') {
    return { allowed: false, limit: null, used: 0, unavailable: true };
  }
  if (unlimitedDoctors.allowed) {
    return { allowed: true, limit: null, used: 0, unavailable: false };
  }

  const { limit } = await getEffectiveLimit(clinicId, 'providers');
  if (limit === null) return { allowed: true, limit, used: 0, unavailable: false };

  let query = supabaseAdmin
    .from('providers')
    .select('id', { count: 'exact', head: true })
    .eq('clinic_id', clinicId)
    .eq('provider_type', 'dentist')
    .is('deleted_at', null);
  if (excludeProviderId) query = query.neq('id', excludeProviderId);
  const { count, error } = await query;
  if (error) throw new Error(error.message);
  const used = count ?? 0;
  return { allowed: used < limit, limit, used, unavailable: false };
}
