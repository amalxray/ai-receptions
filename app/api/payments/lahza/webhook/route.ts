import { NextResponse } from 'next/server';
import { logEvent } from '@/lib/server/logging';
import { enqueueVerifiedPurchase } from '@/lib/analytics/verifiedPurchase';
import { dispatchVerifiedPurchase } from '@/lib/analytics/ga4MeasurementProtocol';
import {
  deleteGa4PurchaseContext,
  getGa4PurchaseClientId,
} from '@/lib/analytics/ga4PurchaseContext';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  LAHZA_SIGNATURE_HEADER,
  clientIpFromHeaders,
  getLahzaConfig,
  isLahzaSourceIp,
  verifyLahzaSignature,
  verifyLahzaTransaction,
} from '@/lib/payments/lahza';
import {
  activateLahzaSubscription,
  lahzaEventKey,
  markLahzaEventProcessed,
  wasLahzaEventProcessed,
} from '@/lib/payments/lahzaActivation';
import { recordGrowthAcquisitionEvent } from '@/lib/analytics/growthAcquisitionEvents';
import { getAttributableGa4SessionId } from '@/lib/analytics/ga4SessionId';
import {
  getClinicProspectAcquisitionContext,
  type ClinicProspectAcquisitionContext,
} from '@/lib/services/prospectIdentity';

export const runtime = 'nodejs';

/**
 * POST /api/payments/lahza/webhook
 *
 * Lahza events (documented): charge.success, refund.pending, refund.processing,
 * refund.processed, refund.failed. No user faces this route and it takes no auth
 * header — security comes from three independent layers:
 *
 *   1. HMAC-SHA512 signature verification when Lahza sends
 *      `x-lahza-signature` (absent → allowed, since Lahza's public docs do not
 *      (yet) document the header; PRESENT-but-wrong → hard 400).
 *   2. Source-IP allowlist against Lahza's published webhook addresses.
 *   3. THE DECIDING LAYER: nothing is activated from this body. Activation does
 *      a live `GET /transaction/verify/:reference` and requires a success status
 *      with a matching amount + currency. A forged `charge.success` therefore
 *      grants nothing — the forged reference either does not exist at Lahza or
 *      was never paid.
 *
 * Responses: 200 for handled/duplicate/ignored events (Lahza retries failures
 * for 72h, so we only return 5xx when a retry could actually help).
 */
export async function POST(req: Request) {
  const rawBody = await req.text();

  // Layer 1 — signature (only enforced when actually provided).
  const signatureState = verifyLahzaSignature(rawBody, req.headers.get(LAHZA_SIGNATURE_HEADER));
  if (signatureState === 'invalid') {
    logEvent('lahza_webhook_invalid_signature', {}, 'error');
    return NextResponse.json({ error: 'invalid signature' }, { status: 400 });
  }

  // Layer 2 — source IP allowlist.
  const ip = clientIpFromHeaders(req.headers);
  if (ip && !isLahzaSourceIp(ip)) {
    logEvent('lahza_webhook_rejected_ip', { ip }, 'error');
    return NextResponse.json({ error: 'forbidden source' }, { status: 403 });
  }
  if (!ip) {
    // Not fatal: layer 3 still decides. Worth flagging in logs.
    logEvent('lahza_webhook_missing_client_ip', { signature: signatureState }, 'error');
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'invalid payload' }, { status: 400 });
  }

  const eventName: string = String(event?.event ?? event?.type ?? 'unknown');
  const data = event?.data ?? {};
  const reference: string | null = data?.reference ? String(data.reference) : null;
  const eventKey = lahzaEventKey(eventName, reference);

  // Durable dedup — the same delivery (or a replay) is processed exactly once.
  try {
    if (await wasLahzaEventProcessed(eventKey)) {
      return NextResponse.json({ received: true, duplicate: true });
    }
  } catch (err) {
    // Ledger unreadable (migration not applied yet) — activation is still
    // idempotent via the intent row, so we continue instead of dropping the event.
    logEvent('lahza_webhook_ledger_unavailable', {
      error: err instanceof Error ? err.message : String(err),
    }, 'error');
  }

  const config = getLahzaConfig();
  if (config.mode === 'unconfigured') {
    logEvent('lahza_webhook_unconfigured', { event: eventName }, 'error');
    return NextResponse.json({ received: true, ignored: 'unconfigured' });
  }

  if (eventName !== 'charge.success') {
    // Refund events do not change entitlement today (documented, deliberate).
    await safeMark(eventKey, eventName, reference, null, 'skipped');
    return NextResponse.json({ received: true, ignored: eventName });
  }

  if (!reference) {
    await safeMark(eventKey, eventName, null, null, 'skipped');
    logEvent('lahza_webhook_missing_reference', { event: eventName }, 'error');
    return NextResponse.json({ received: true, ignored: 'no-reference' });
  }

  try {
    const outcome = await activateLahzaSubscription(reference, 'webhook');

    if (outcome.status === 'unknown_reference') {
      // Not our transaction (or a stale/manual call): ack so Lahza stops retrying.
      await safeMark(eventKey, eventName, reference, null, 'skipped');
      return NextResponse.json({ received: true, ignored: 'unknown-reference' });
    }

    if (outcome.status === 'activated' || outcome.status === 'already_active') {
      await recordLahzaPurchaseFromWebhook(reference, outcome.clinicId, outcome.planId);
    }

    await safeMark(eventKey, eventName, reference, outcome.clinicId, 'processed');
    return NextResponse.json({ received: true, status: outcome.status });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logEvent('lahza_webhook_handler_error', { error: message, event: eventName, reference }, 'error');
    await safeMark(eventKey, eventName, reference, null, 'error');
    // 500 → Lahza retries (transient gateway/DB failures are recoverable).
    return NextResponse.json({ error: 'handler error', detail: message }, { status: 500 });
  }
}

async function recordLahzaPurchaseFromWebhook(reference: string, clinicId: string, planId: string) {
  const { data: intent, error } = await supabaseAdmin
    .from('payment_checkout_intents')
    .select('amount_minor, currency, status, metadata')
    .eq('provider', 'lahza')
    .eq('reference', reference)
    .eq('clinic_id', clinicId)
    .maybeSingle();
  if (error) throw new Error(`LAHZA_PURCHASE_INTENT_LOOKUP_FAILED: ${error.message}`);
  if (intent?.status !== 'paid' || typeof intent.amount_minor !== 'number' || typeof intent.currency !== 'string') {
    throw new Error(`LAHZA_PURCHASE_INTENT_NOT_SETTLED: ${reference}`);
  }

  const verified = await verifyLahzaTransaction(reference);
  if (verified.status !== 'success') {
    throw new Error(`LAHZA_PURCHASE_VERIFICATION_NOT_SUCCESSFUL: ${reference}`);
  }
  if (
    !Number.isSafeInteger(verified.amountMinor) ||
    verified.amountMinor < intent.amount_minor ||
    verified.currency !== intent.currency.toLowerCase()
  ) {
    logEvent('lahza_purchase_verification_mismatch', { clinic_id: clinicId, reference }, 'error');
    return;
  }

  const clientId = await getGa4PurchaseClientId('lahza', reference);
  const metadata = intent.metadata && typeof intent.metadata === 'object'
    ? intent.metadata as Record<string, unknown>
    : {};
  const gaSessionId = getAttributableGa4SessionId(metadata.ga_session_id);
  await enqueueVerifiedPurchase({
    provider: 'lahza',
    transactionId: reference,
    clinicId,
    planId,
    amountMinor: verified.amountMinor,
    currency: verified.currency,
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
      sourceKey: `paid_subscription:${reference}`,
      prospectId: acquisitionContext?.prospectId ?? undefined,
      source: acquisitionContext?.source ?? undefined,
      utmSource: acquisitionContext?.utmSource ?? undefined,
      utmCampaign: acquisitionContext?.utmCampaign ?? undefined,
      utmContent: acquisitionContext?.utmContent ?? undefined,
      sessionId: gaSessionId ?? undefined,
      metadata: { stage: 'paid_subscription', clinic_id: clinicId, verified: true },
    });
  }
  await deleteGa4PurchaseContext('lahza', reference);
  await dispatchVerifiedPurchase('lahza', reference);
}

async function safeMark(
  eventKey: string,
  event: string,
  reference: string | null,
  clinicId: string | null,
  outcome: 'processed' | 'skipped' | 'error'
) {
  try {
    await markLahzaEventProcessed(eventKey, event, reference, clinicId, outcome);
  } catch {
    // Ledger write failures must never break webhook acknowledgement.
  }
}
