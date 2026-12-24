import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const subscriptionSchema = z.object({
  clinic_id: z.string().uuid(),
  appointment_id: z.string().uuid(),
  subscription: z.object({
    endpoint: z.string().url().max(2048),
    keys: z.object({ p256dh: z.string().min(1).max(512), auth: z.string().min(1).max(512) }),
  }),
  user_agent: z.string().max(512).nullable().optional(),
}).strict();

function errorResponse(code: string, error: string, status: number) {
  return NextResponse.json({ code, error }, { status });
}

function databaseError(context: string, clinicId: string, appointmentId: string, error: { message: string }) {
  logEvent('web_push_subscribe_database_error', {
    context,
    clinic_id: clinicId,
    appointment_id: appointmentId,
    error: error.message,
  }, 'error');
  return errorResponse('SUBSCRIPTION_DB_ERROR', 'Unable to save push subscription', 500);
}

export async function POST(req: Request) {
  const parsed = subscriptionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse('INVALID_PUSH_SUBSCRIPTION', 'Invalid push subscription', 400);
  }

  const { clinic_id, appointment_id, subscription, user_agent } = parsed.data;
  const { data: clinic, error: clinicError } = await supabaseAdmin
    .from('clinics')
    .select('id')
    .eq('id', clinic_id)
    .is('deleted_at', null)
    .maybeSingle();
  if (clinicError) return databaseError('clinic_lookup', clinic_id, appointment_id, clinicError);
  if (!clinic) return errorResponse('CLINIC_NOT_FOUND', 'Clinic not found', 404);

  const { data: appointment, error: appointmentError } = await supabaseAdmin
    .from('appointments')
    .select('id, patient_id')
    .eq('id', appointment_id)
    .eq('clinic_id', clinic_id)
    .is('deleted_at', null)
    .maybeSingle();
  if (appointmentError) return databaseError('appointment_lookup', clinic_id, appointment_id, appointmentError);
  if (!appointment) return errorResponse('APPOINTMENT_NOT_FOUND', 'Appointment not found', 404);
  if (!appointment.patient_id) return errorResponse('PATIENT_NOT_LINKED', 'Appointment has no linked patient', 404);

  const { data: existing, error: existingError } = await supabaseAdmin
    .from('push_subscriptions')
    .select('patient_id')
    .eq('endpoint', subscription.endpoint)
    .maybeSingle();
  if (existingError) return databaseError('endpoint_lookup', clinic_id, appointment_id, existingError);
  if (existing?.patient_id && existing.patient_id !== appointment.patient_id) {
    return errorResponse('ENDPOINT_OWNED_BY_OTHER_PATIENT', 'Push subscription belongs to another patient', 409);
  }

  const { data, error } = await supabaseAdmin
    .from('push_subscriptions')
    .upsert({
      clinic_id,
      patient_id: appointment.patient_id,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      user_agent: user_agent ?? null,
      last_used_at: new Date().toISOString(),
      is_active: true,
    }, { onConflict: 'endpoint' })
    .select('id, is_active')
    .single();

  if (error) return databaseError('subscription_upsert', clinic_id, appointment_id, error);
  return NextResponse.json({ data }, { status: 201 });
}
