import { NextResponse } from 'next/server';
import { z } from 'zod';
import { PADDLE_PRICES } from '@/lib/config/paddle';
import { FOUNDING_SLOTS_TOTAL } from '@/lib/landing/landing-copy';
import { supabaseAdmin } from '@/lib/supabase/admin';

const requestSchema = z.object({
  tier: z.enum(['basic', 'advanced', 'center']),
  // Optional for an already-known tenant. New signups do not have a clinic row yet.
  clinicSlug: z.string().trim().min(1).max(120).optional(),
});

const protectedClinicSlug = 'amal-x-ray-center';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_PADDLE_CHECKOUT_REQUEST' }, { status: 400 });
  }

  const { tier, clinicSlug } = parsed.data;
  let existingClinic: { id: string; slug: string; is_founding_member: boolean | null } | null = null;

  if (clinicSlug) {
    const { data, error } = await supabaseAdmin
      .from('clinics')
      .select('id, slug, is_founding_member')
      .eq('slug', clinicSlug)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) return NextResponse.json({ error: 'CLINIC_LOOKUP_FAILED' }, { status: 503 });
    existingClinic = data;
  }

  if (existingClinic?.slug === protectedClinicSlug || existingClinic?.is_founding_member === true) {
    return NextResponse.json({ priceId: PADDLE_PRICES[tier].regular, mode: 'regular' });
  }

  if (existingClinic) {
    const { data: activeSubscriptions, error } = await supabaseAdmin
      .from('subscriptions')
      .select('id, plan_id, status, billing_status')
      .eq('clinic_id', existingClinic.id)
      .is('deleted_at', null)
      .in('status', ['active', 'trialing', 'past_due']);

    if (error) return NextResponse.json({ error: 'SUBSCRIPTION_LOOKUP_FAILED' }, { status: 503 });
    const hasActivePaidSubscription = (activeSubscriptions ?? []).some((subscription) => subscription.plan_id !== 'free_trial');
    if (hasActivePaidSubscription) {
      return NextResponse.json({ priceId: PADDLE_PRICES[tier].regular, mode: 'regular' });
    }
  }

  // These columns are added in the later Paddle webhook task. Until then, fail
  // closed to the regular price rather than guessing or counting demo clinics.
  const { count, error: foundingCountError } = await supabaseAdmin
    .from('subscriptions')
    .select('id', { count: 'exact', head: true })
    .not('paddle_subscription_id', 'is', null)
    .eq('is_founding_member', true);

  if (foundingCountError || (count ?? FOUNDING_SLOTS_TOTAL) >= FOUNDING_SLOTS_TOTAL) {
    return NextResponse.json({ priceId: PADDLE_PRICES[tier].regular, mode: 'regular' });
  }

  return NextResponse.json({ priceId: PADDLE_PRICES[tier].founding, mode: 'founding' });
}
