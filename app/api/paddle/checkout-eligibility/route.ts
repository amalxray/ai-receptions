import { NextResponse } from 'next/server';
import { z } from 'zod';
import { PADDLE_PRICES, requireApiKey, requireClientToken } from '@/lib/config/paddle';
import { supabase } from '@/lib/supabase';
import { supabaseAdmin } from '@/lib/supabase/admin';

const requestSchema = z.object({
  tier: z.enum(['basic', 'advanced', 'center']),
});

const protectedClinicSlug = 'amal-x-ray-center';
const foundingLimit = 19;

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  requireClientToken();
  requireApiKey();

  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 });

  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData.user) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 });

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_PADDLE_CHECKOUT_REQUEST' }, { status: 400 });
  }
  const { tier } = parsed.data;

  const { data: membership, error: membershipError } = await supabaseAdmin
    .from('clinic_users')
    .select('clinic_id')
    .eq('user_id', authData.user.id)
    .is('deleted_at', null)
    .limit(1)
    .maybeSingle();

  if (membershipError || !membership) {
    return NextResponse.json({ error: 'CLINIC_MEMBERSHIP_REQUIRED' }, { status: 403 });
  }

  const { data: existingClinic, error: clinicError } = await supabaseAdmin
    .from('clinics')
    .select('id, slug, is_founding_member')
    .eq('id', membership.clinic_id)
    .is('deleted_at', null)
    .maybeSingle();

  if (clinicError || !existingClinic) return NextResponse.json({ error: 'CLINIC_LOOKUP_FAILED' }, { status: 503 });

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

  if (foundingCountError || (count ?? foundingLimit) >= foundingLimit) {
    return NextResponse.json({ priceId: PADDLE_PRICES[tier].regular, mode: 'regular' });
  }

  return NextResponse.json({ priceId: PADDLE_PRICES[tier].founding, mode: 'founding' });
}
