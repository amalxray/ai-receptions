// Stripe webhook (server-side, no auth — protected by Stripe signature verification).
// Handles both platform subscription webhooks and patient-portal billing events.
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { getStripeConfig, verifyStripeSignature } from '@/lib/payments/stripe';
import { enqueueVerifiedPurchase } from '@/lib/analytics/verifiedPurchase';
import { dispatchVerifiedPurchase } from '@/lib/analytics/ga4MeasurementProtocol';
import {
  deleteGa4PurchaseContext,
  getGa4PurchaseClientId,
} from '@/lib/analytics/ga4PurchaseContext';
import {
  handleConnectAccountUpdated,
  handlePortalDispute,
  handlePortalIntentFailed,
  handlePortalIntentSucceeded,
} from '@/lib/services/portalPayments';
import { handlePortalRefundEvent } from '@/lib/services/portalRefunds';
import { recordGrowthAcquisitionEvent } from '@/lib/analytics/growthAcquisitionEvents';
import { getAttributableGa4SessionId } from '@/lib/analytics/ga4SessionId';
import {
  getClinicProspectAcquisitionContext,
  type ClinicProspectAcquisitionContext,
} from '@/lib/services/prospectIdentity';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const rawBody = await req.text();
  const config = getStripeConfig();
  const signature = req.headers.get('stripe-signature');

  if (!verifyStripeSignature(rawBody, signature, config.webhookSecret)) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 400 });
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'invalid payload' }, { status: 400 });
  }

  try {
    if (event.type === 'payment_intent.succeeded') {
      await handlePortalIntentSucceeded(event.data?.object);
    } else if (event.type === 'payment_intent.payment_failed') {
      await handlePortalIntentFailed(event.data?.object);
    } else if (event.type === 'charge.dispute.created') {
      await handlePortalDispute(event.data?.object);
    } else if (event.type === 'account.updated') {
      await handleConnectAccountUpdated(event.data?.object);
    } else if (event.type === 'refund.updated' || event.type === 'refund.failed') {
      await handlePortalRefundEvent(event.data?.object);
    } else if (event.type === 'checkout.session.completed') {
      await handleCheckoutCompleted(event.data?.object);
    } else if (event.type === 'checkout.session.async_payment_succeeded') {
      await recordStripePurchaseFromWebhook(event.data?.object);
    } else if (event.type === 'invoice.payment_failed') {
      await handlePaymentFailed(event.data?.object);
    } else if (event.type === 'customer.subscription.deleted') {
      await handleSubscriptionDeleted(event.data?.object);
    }
    return NextResponse.json({ received: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logEvent('payment_webhook_handler_error', { error: message, type: event.type }, 'error');
    return NextResponse.json({ error: 'handler error' }, { status: 500 });
  }
}

async function handleCheckoutCompleted(checkout: any) {
  const clinicId: string | undefined = checkout.client_reference_id;
  const sessionId: string | undefined = checkout.id;
  const planMeta: string | undefined = checkout?.metadata?.plan_id;
  const customer: string | undefined = checkout?.customer;
  const stripeSubscription: string | undefined = checkout?.subscription;
  if (!clinicId || !sessionId) return;
  if (!planMeta) {
    logEvent('payment_webhook_missing_plan_metadata', { clinic_id: clinicId, session_id: sessionId }, 'error');
    return;
  }

  const { data: existing } = await supabaseAdmin
    .from('subscriptions')
    .select('id, stripe_checkout_session_id, status')
    .eq('clinic_id', clinicId)
    .is('deleted_at', null)
    .maybeSingle();
  if (existing?.stripe_checkout_session_id === sessionId && existing?.status === 'active') {
    await recordStripePurchaseFromWebhook(checkout);
    return;
  }

  const isYearly = checkout?.metadata?.billing_interval === 'year';
  const now = new Date();
  const periodEnd = new Date(now);
  if (isYearly) periodEnd.setFullYear(now.getFullYear() + 1);
  else periodEnd.setMonth(now.getMonth() + 1);

  const payload = {
    clinic_id: clinicId,
    plan_id: planMeta,
    status: 'active' as const,
    billing_status: isYearly ? 'yearly' : 'monthly',
    current_period_start: now.toISOString(),
    current_period_end: periodEnd.toISOString(),
    cancel_at_period_end: false,
    billing_customer_id: customer ?? null,
    stripe_customer_id: customer ?? null,
    stripe_subscription_id: stripeSubscription ?? null,
    stripe_checkout_session_id: sessionId,
    deleted_at: null,
  };

  if (existing) {
    const { error } = await supabaseAdmin.from('subscriptions').update(payload).eq('id', existing.id);
    if (error) throw new Error(`STRIPE_SUBSCRIPTION_UPDATE_FAILED: ${error.message}`);
  } else {
    const { error } = await supabaseAdmin.from('subscriptions').insert(payload);
    if (error) throw new Error(`STRIPE_SUBSCRIPTION_INSERT_FAILED: ${error.message}`);
  }
  logEvent('stripe_checkout_completed', { clinic_id: clinicId, session_id: sessionId });
  await recordStripePurchaseFromWebhook(checkout);
}

async function recordStripePurchaseFromWebhook(checkout: any) {
  const clinicId: unknown = checkout?.client_reference_id;
  const sessionId: unknown = checkout?.id;
  const planId: unknown = checkout?.metadata?.plan_id;
  const gaSessionId = getAttributableGa4SessionId(checkout?.metadata?.ga_session_id);
  const amountMinor: unknown = checkout?.amount_total;
  const currency: unknown = checkout?.currency;

  if (checkout?.payment_status !== 'paid') return;
  if (
    typeof clinicId !== 'string' ||
    typeof sessionId !== 'string' ||
    typeof planId !== 'string' ||
    typeof amountMinor !== 'number' ||
    !Number.isSafeInteger(amountMinor) ||
    typeof currency !== 'string'
  ) {
    logEvent('stripe_purchase_webhook_missing_payment_details', { session_id: sessionId ?? null }, 'error');
    return;
  }

  const { data: subscription, error } = await supabaseAdmin
    .from('subscriptions')
    .select('plan_id, status, stripe_checkout_session_id')
    .eq('clinic_id', clinicId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new Error(`STRIPE_PURCHASE_SUBSCRIPTION_LOOKUP_FAILED: ${error.message}`);
  if (
    subscription?.status !== 'active' ||
    subscription.stripe_checkout_session_id !== sessionId ||
    subscription.plan_id !== planId
  ) {
    logEvent('stripe_purchase_webhook_subscription_mismatch', { clinic_id: clinicId, session_id: sessionId }, 'error');
    return;
  }

  const clientId = await getGa4PurchaseClientId('stripe', sessionId);
  await enqueueVerifiedPurchase({
    provider: 'stripe',
    transactionId: sessionId,
    clinicId,
    planId,
    amountMinor,
    currency,
    clientId,
  });
  let acquisitionContext: ClinicProspectAcquisitionContext | null = null;
  try {
    acquisitionContext = await getClinicProspectAcquisitionContext(clinicId);
  } catch (error) {
    logEvent('paid_subscription_attribution_lookup_failed', {
      clinic_id: clinicId,
      error: error instanceof Error ? error.message : 'Unknown error',
    }, 'warn');
  }
  if (clinicId !== '14f6ad3a-f9bf-4108-a809-7e96ad3e2bf5') {
    await recordGrowthAcquisitionEvent({
      type: 'paid_subscription',
      sourceKey: `paid_subscription:${sessionId}`,
      prospectId: acquisitionContext?.prospectId ?? undefined,
      source: acquisitionContext?.source ?? undefined,
      utmSource: acquisitionContext?.utmSource ?? undefined,
      utmCampaign: acquisitionContext?.utmCampaign ?? undefined,
      utmContent: acquisitionContext?.utmContent ?? undefined,
      sessionId: gaSessionId ?? undefined,
      metadata: { stage: 'paid_subscription', clinic_id: clinicId, verified: true },
    });
  }
  await deleteGa4PurchaseContext('stripe', sessionId);
  await dispatchVerifiedPurchase('stripe', sessionId);
}

async function handlePaymentFailed(invoice: any) {
  const customer = invoice?.customer;
  if (!customer) return;
  const { data } = await supabaseAdmin
    .from('subscriptions')
    .select('id')
    .eq('billing_customer_id', customer)
    .is('deleted_at', null)
    .maybeSingle();
  if (data) {
    await supabaseAdmin.from('subscriptions').update({ status: 'past_due' }).eq('id', data.id);
    logEvent('stripe_payment_failed', { customer });
  }
}

async function handleSubscriptionDeleted(subscription: any) {
  const stripeSub = subscription?.id;
  if (!stripeSub) return;
  const { data } = await supabaseAdmin
    .from('subscriptions')
    .select('id')
    .eq('stripe_subscription_id', stripeSub)
    .is('deleted_at', null)
    .maybeSingle();
  if (data) {
    await supabaseAdmin.from('subscriptions').update({ status: 'canceled', cancel_at_period_end: true }).eq('id', data.id);
    logEvent('stripe_subscription_canceled', { stripe_sub_id: stripeSub });
  }
}