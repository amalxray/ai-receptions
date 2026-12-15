import {
  canUseFeature,
  FEATURE_KEYS,
  getRequiredPlan,
  isFeatureKey,
  type FeatureKey,
} from './featureGate';
import { getPlan } from './plans';
import { effectivePlanIdFor, loadSubscriptionRow } from './entitlements';
import {
  applyFeatureOverride,
  isActiveEntitlementOverride,
  listClinicEntitlementOverrides,
  type ClinicEntitlementOverride,
} from './entitlementOverrides';
import { logEvent } from '@/lib/server/logging';

/**
 * Server-side feature gate (Phase 2 — API protection).
 *
 * Resolves the clinic's effective plan through the approved 15C status policy
 * (same source as every other entitlement), then applies the plan→feature
 * matrix and active clinic-level overrides. Usage counters are NOT consumed
 * here (assertEntitlement stays responsible for metered resources).
 *
 * Legacy grandfathering: 'founding' subscriptions keep every feature
 * (canUseFeature handles it), so live founding clinics are never downgraded.
 *
 * Never import from a client component (imports supabaseAdmin indirectly via
 * lib/subscription/entitlements).
 */
/**
 * FLAT decision object — every field is present in EVERY branch, so API routes
 * (HTTP 402 payload) never have to narrow a union and can always read
 * `requiredPlan` / `planNameAr`. Both are empty strings when the feature is
 * allowed (nothing to upgrade to).
 */
export interface FeatureGateDecision {
  /** True when the plan unlocks the feature. */
  allowed: boolean;
  /** The clinic's effective plan id (canonical gating tier). */
  planId: string;
  /** Cheapest plan id that unlocks the feature; '' when allowed. */
  requiredPlan: string;
  /** Arabic name of `requiredPlan`; '' when allowed. */
  planNameAr: string;
  reason?: 'allowed' | 'plan_required' | 'unknown_feature' | 'override_unavailable';
  override?: ClinicEntitlementOverride | null;
}

export type ClinicFeatureEntitlementState = {
  planId: string;
  features: Record<FeatureKey, {
    planEnabled: boolean;
    enabled: boolean;
    override: ClinicEntitlementOverride | null;
  }>;
};

export async function getClinicFeatureEntitlements(clinicId: string): Promise<ClinicFeatureEntitlementState> {
  const row = await loadSubscriptionRow(clinicId);
  const { planId } = effectivePlanIdFor(row);
  const overrides = await listClinicEntitlementOverrides(clinicId);
  const overrideByKey = new Map(
    overrides
      .filter((override) => isActiveEntitlementOverride(override))
      .map((override) => [override.entitlement_key, override])
  );
  const features = Object.fromEntries(
    FEATURE_KEYS.map((feature) => {
      const planEnabled = canUseFeature(planId, feature);
      const override = overrideByKey.get(feature) ?? null;
      return [
        feature,
        {
          planEnabled,
          enabled: applyFeatureOverride(planEnabled, override),
          override,
        },
      ];
    })
  ) as ClinicFeatureEntitlementState['features'];
  return { planId, features };
}

export async function featureGateForClinic(
  clinicId: string,
  feature: string
): Promise<FeatureGateDecision> {
  if (!isFeatureKey(feature)) {
    return {
      allowed: false,
      planId: 'limited',
      requiredPlan: 'center',
      planNameAr: getPlan('center').name,
      reason: 'unknown_feature',
    };
  }

  try {
    const state = await getClinicFeatureEntitlements(clinicId);
    const decision = state.features[feature];
    if (decision.enabled) {
      return {
        allowed: true,
        planId: state.planId,
        requiredPlan: '',
        planNameAr: '',
        reason: 'allowed',
        override: decision.override,
      };
    }

    const required = getRequiredPlan(feature);
    const plan = getPlan(required);
    return {
      allowed: false,
      planId: state.planId,
      requiredPlan: required,
      planNameAr: plan?.name ?? required,
      reason: 'plan_required',
      override: decision.override,
    };
  } catch (error) {
    logEvent('clinic_feature_override_lookup_error', {
      clinic_id: clinicId,
      feature,
      error: error instanceof Error ? error.message : String(error),
    }, 'error');
    return {
      allowed: false,
      planId: 'limited',
      requiredPlan: 'center',
      planNameAr: getPlan('center').name,
      reason: 'override_unavailable',
    };
  }
}

export { getRequiredPlan } from './featureGate';
