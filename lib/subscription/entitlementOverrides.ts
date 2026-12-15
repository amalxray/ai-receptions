import { supabaseAdmin } from '@/lib/supabase/admin';

export type EntitlementOverrideType = 'enabled' | 'disabled' | 'limit_value';

export type ClinicEntitlementOverride = {
  id: string;
  clinic_id: string;
  entitlement_key: string;
  override_type: EntitlementOverrideType;
  value: unknown;
  reason: string;
  expires_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

const OVERRIDE_COLUMNS =
  'id, clinic_id, entitlement_key, override_type, value, reason, expires_at, created_by, created_at, updated_at';

export function isActiveEntitlementOverride(
  override: ClinicEntitlementOverride | null | undefined,
  now = Date.now()
): override is ClinicEntitlementOverride {
  if (!override) return false;
  if (override.expires_at === null) return true;
  const expiresAt = Date.parse(override.expires_at);
  return Number.isFinite(expiresAt) && expiresAt > now;
}

export async function listClinicEntitlementOverrides(
  clinicId: string
): Promise<ClinicEntitlementOverride[]> {
  const { data, error } = await supabaseAdmin
    .from('clinic_entitlement_overrides')
    .select(OVERRIDE_COLUMNS)
    .eq('clinic_id', clinicId)
    .order('entitlement_key', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as ClinicEntitlementOverride[];
}

export async function getActiveClinicEntitlementOverride(
  clinicId: string,
  entitlementKey: string
): Promise<ClinicEntitlementOverride | null> {
  const { data, error } = await supabaseAdmin
    .from('clinic_entitlement_overrides')
    .select(OVERRIDE_COLUMNS)
    .eq('clinic_id', clinicId)
    .eq('entitlement_key', entitlementKey)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const override = (data ?? null) as ClinicEntitlementOverride | null;
  return isActiveEntitlementOverride(override) ? override : null;
}

export function applyFeatureOverride(
  planEnabled: boolean,
  override: ClinicEntitlementOverride | null
): boolean {
  if (!isActiveEntitlementOverride(override)) return planEnabled;
  if (override.override_type === 'enabled') return true;
  if (override.override_type === 'disabled') return false;
  throw new Error(`Invalid limit override for feature "${override.entitlement_key}"`);
}

export function applyLimitOverride(
  planLimit: number | null,
  override: ClinicEntitlementOverride | null
): number | null {
  if (!isActiveEntitlementOverride(override) || override.override_type !== 'limit_value') {
    return planLimit;
  }
  if (override.value === null) return null;
  if (
    typeof override.value !== 'number'
    || !Number.isSafeInteger(override.value)
    || override.value < 0
  ) {
    throw new Error(`Invalid limit override for "${override.entitlement_key}"`);
  }
  return override.value;
}
