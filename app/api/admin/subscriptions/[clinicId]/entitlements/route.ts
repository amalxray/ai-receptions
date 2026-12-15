import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { FEATURE_KEYS, FEATURE_LABELS_AR } from '@/lib/subscription/featureGate';
import { getClinicFeatureEntitlements } from '@/lib/subscription/featureGateServer';
import {
  ENTITLEMENT_RESOURCES,
  RESOURCE_LABELS_AR,
  getEntitlementState,
  getPlanResourceLimit,
} from '@/lib/subscription/entitlements';
import {
  ACTIVITY_CAPABILITY_REGISTRY,
  getActivityEntitlementState,
} from '@/lib/subscription/activityEntitlements';
import {
  isActiveEntitlementOverride,
  listClinicEntitlementOverrides,
} from '@/lib/subscription/entitlementOverrides';

type RouteContext = { params: Promise<{ clinicId: string }> };

const clinicIdSchema = z.string().uuid();
const limitKeys = new Set<string>([
  ...ENTITLEMENT_RESOURCES,
  ...Object.keys(ACTIVITY_CAPABILITY_REGISTRY),
]);

const setOverrideSchema = z.object({
  entitlement_key: z.string().trim().min(1).max(100),
  override_type: z.enum(['enabled', 'disabled', 'limit_value']),
  value: z.union([z.boolean(), z.number().int().min(0), z.null()]).optional(),
  reason: z.string().trim().min(1).max(500),
  expires_at: z.string().datetime({ offset: true }).nullable().optional(),
}).superRefine((value, context) => {
  const isFeature = (FEATURE_KEYS as readonly string[]).includes(value.entitlement_key);
  const isLimit = limitKeys.has(value.entitlement_key);
  if (!isFeature && !isLimit) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['entitlement_key'], message: 'Unknown entitlement key' });
    return;
  }
  if (value.override_type === 'limit_value') {
    if (!isLimit || (typeof value.value !== 'number' && value.value !== null)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: 'Invalid limit override' });
    }
    return;
  }
  if (!isFeature || value.value !== undefined && value.value !== (value.override_type === 'enabled')) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['override_type'], message: 'Invalid feature override' });
  }
});

async function validateClinicId(clinicId: string) {
  const parsed = clinicIdSchema.safeParse(clinicId);
  if (!parsed.success) return null;
  const { data, error } = await supabaseAdmin
    .from('clinics')
    .select('id, name, activity_type')
    .eq('id', parsed.data)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
/** GET /api/admin/subscriptions/[clinicId]/entitlements */
export async function GET(req: Request, context: RouteContext) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  try {
    const { clinicId } = await context.params;
    const clinic = await validateClinicId(clinicId);
    if (!clinic) return NextResponse.json({ error: 'Clinic not found' }, { status: 404 });

    const [subscriptionResult, entitlementState, featureState, overrides, activityState] = await Promise.all([
      supabaseAdmin
        .from('subscriptions')
        .select('id, plan_id, status, billing_status, current_period_start, current_period_end, trial_end')
        .eq('clinic_id', clinic.id)
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      getEntitlementState(clinic.id),
      getClinicFeatureEntitlements(clinic.id),
      listClinicEntitlementOverrides(clinic.id),
      getActivityEntitlementState(clinic.id),
    ]);
    if (subscriptionResult.error) throw new Error(subscriptionResult.error.message);

    const overridesByKey = new Map(overrides.map((override) => [override.entitlement_key, override]));
    const resources = await Promise.all(ENTITLEMENT_RESOURCES.map(async (key) => {
      const planValue = await getPlanResourceLimit(entitlementState.planId, key);
      return {
        key,
        label: RESOURCE_LABELS_AR[key],
        planLimit: planValue.limit,
        effectiveLimit: entitlementState.resources[key].limit,
        used: entitlementState.resources[key].used,
        override: overridesByKey.get(key) ?? null,
      };
    }));

    const features = Object.entries(featureState.features).map(([key, value]) => ({
      key,
      label: FEATURE_LABELS_AR[key as keyof typeof FEATURE_LABELS_AR] ?? key,
      planEnabled: value.planEnabled,
      enabled: value.enabled,
      override: overridesByKey.get(key) ?? null,
      overrideActive: isActiveEntitlementOverride(overridesByKey.get(key)),
    }));

    const activities = activityState.capabilities.map((capability) => ({
      ...capability,
      override: overridesByKey.get(capability.capabilityKey) ?? null,
      overrideActive: isActiveEntitlementOverride(overridesByKey.get(capability.capabilityKey)),
    }));

    return NextResponse.json({
      data: {
        clinic,
        subscription: subscriptionResult.data,
        planId: entitlementState.planId,
        status: entitlementState.status,
        degraded: entitlementState.degraded,
        features,
        resources,
        activities,
        overrides,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logEvent('admin_subscription_entitlements_get_error', { error: message }, 'error');
    return NextResponse.json({ error: 'تعذر تحميل استحقاقات الاشتراك' }, { status: 500 });
  }
}

/** POST /api/admin/subscriptions/[clinicId]/entitlements */
export async function POST(req: Request, context: RouteContext) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  try {
    const { clinicId } = await context.params;
    const clinic = await validateClinicId(clinicId);
    if (!clinic) return NextResponse.json({ error: 'Clinic not found' }, { status: 404 });

    const body = await req.json().catch(() => null);
    const parsed = setOverrideSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid override', details: parsed.error.flatten() }, { status: 400 });
    }
    if (parsed.data.expires_at && Date.parse(parsed.data.expires_at) <= Date.now()) {
      return NextResponse.json({ error: 'Override expiration must be in the future' }, { status: 400 });
    }
    const value = parsed.data.override_type === 'enabled'
      ? true
      : parsed.data.override_type === 'disabled'
        ? false
        : parsed.data.value;
    const { data, error } = await supabaseAdmin.rpc('admin_set_clinic_entitlement_override', {
      p_actor_user_id: gate.admin.user_id,
      p_clinic_id: clinic.id,
      p_entitlement_key: parsed.data.entitlement_key,
      p_override_type: parsed.data.override_type,
      p_value: value,
      p_reason: parsed.data.reason,
      p_expires_at: parsed.data.expires_at ?? null,
    });
    if (error) throw new Error(error.message);
    logEvent('admin_subscription_entitlement_override_set', {
      clinic_id: clinic.id,
      entitlement_key: parsed.data.entitlement_key,
      override_type: parsed.data.override_type,
    });
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logEvent('admin_subscription_entitlement_override_set_error', { error: message }, 'error');
    return NextResponse.json({ error: 'تعذر حفظ Override للاستحقاق' }, { status: 500 });
  }
}
