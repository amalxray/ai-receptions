import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { FEATURE_KEYS } from '@/lib/subscription/featureGate';
import { ENTITLEMENT_RESOURCES } from '@/lib/subscription/entitlements';
import { ACTIVITY_CAPABILITY_REGISTRY } from '@/lib/subscription/activityEntitlements';

type RouteContext = { params: Promise<{ clinicId: string; key: string }> };
const clinicIdSchema = z.string().uuid();
const limitKeys = new Set<string>([
  ...ENTITLEMENT_RESOURCES,
  ...Object.keys(ACTIVITY_CAPABILITY_REGISTRY),
]);

/** DELETE /api/admin/subscriptions/[clinicId]/entitlements/[key] */
export async function DELETE(req: Request, context: RouteContext) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  try {
    const { clinicId, key } = await context.params;
    const parsedClinicId = clinicIdSchema.safeParse(clinicId);
    if (!parsedClinicId.success) return NextResponse.json({ error: 'Clinic not found' }, { status: 404 });
    const entitlementKey = key;
    const isFeature = (FEATURE_KEYS as readonly string[]).includes(entitlementKey);
    if (!isFeature && !limitKeys.has(entitlementKey)) {
      return NextResponse.json({ error: 'Unknown entitlement key' }, { status: 400 });
    }

    const { data: clinic, error: clinicError } = await supabaseAdmin
      .from('clinics')
      .select('id')
      .eq('id', parsedClinicId.data)
      .maybeSingle();
    if (clinicError) throw new Error(clinicError.message);
    if (!clinic) return NextResponse.json({ error: 'Clinic not found' }, { status: 404 });

    const { error } = await supabaseAdmin.rpc('admin_delete_clinic_entitlement_override', {
      p_actor_user_id: gate.admin.user_id,
      p_clinic_id: clinic.id,
      p_entitlement_key: entitlementKey,
    });
    if (error) throw new Error(error.message);
    logEvent('admin_subscription_entitlement_override_removed', {
      clinic_id: clinic.id,
      entitlement_key: entitlementKey,
    });
    return NextResponse.json({ data: { removed: true } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logEvent('admin_subscription_entitlement_override_remove_error', { error: message }, 'error');
    return NextResponse.json(
      { error: 'تعذر إزالة Override للاستحقاق' },
      { status: message.includes('OVERRIDE_NOT_FOUND') ? 404 : 500 }
    );
  }
}
