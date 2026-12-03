import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';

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

export async function POST(req: Request) {
  const parsed = subscriptionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid push subscription' }, { status: 400 });
  }

  const { clinic_id, appointment_id, subscription, user_agent } = parsed.data;
  const { data: clinic, error: clinicError } = await supabaseAdmin
    .from('clinics')
    .select('id')
    .eq('id', clinic_id)
    .is('deleted_at', null)
    .maybeSingle();
  if (clinicError || !clinic) return NextResponse.json({ error: 'Clinic not found' }, { status: 404 });

  const { data: appointment, error: appointmentError } = await supabaseAdmin
    .from('appointments')
    .select('id, patient_id')
    .eq('id', appointment_id)
    .eq('clinic_id', clinic_id)
    .is('deleted_at', null)
    .maybeSingle();
  if (appointmentError || !appointment?.patient_id) {
    return NextResponse.json({ error: 'Appointment or patient not found' }, { status: 404 });
  }

  const { data: existing, error: existingError } = await supabaseAdmin
    .from('push_subscriptions')
    .select('patient_id')
    .eq('endpoint', subscription.endpoint)
    .maybeSingle();
  if (existingError) return NextResponse.json({ error: 'Unable to inspect push subscription' }, { status: 500 });
  if (existing?.patient_id && existing.patient_id !== appointment.patient_id) {
    return NextResponse.json({ error: 'Push subscription belongs to another patient' }, { status: 409 });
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

  if (error) return NextResponse.json({ error: 'Unable to save push subscription' }, { status: 500 });
  return NextResponse.json({ data }, { status: 201 });
}
