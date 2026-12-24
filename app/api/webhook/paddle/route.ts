import { createHmac, timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';
import { PADDLE_WEBHOOK_SECRET } from '@/lib/config/paddle';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { resolvePaddlePlanId } from '@/lib/payments/paddlePlanMap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type DbStatus = 'active' | 'past_due' | 'canceled' | 'trialing' | 'unpaid';

function verifyPaddleSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  const values = new Map<string, string[]>();
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    values.set(key, [...(values.get(key) ?? []), value]);
  }
  const timestamp = values.get('ts')?.[0];
  const signatures = values.get('h1') ?? [];
  const timestampNumber = Number(timestamp);
  if (!timestamp || !Number.isFinite(timestampNumber) || signatures.length === 0) return false;
  if (Math.abs(Date.now() / 1000 - timestampNumber) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}:${rawBody}`, 'utf8').digest('hex');
  return signatures.some((signature) => {
    const actual = Buffer.from(signature, 'hex');
    const computed = Buffer.from(expected, 'hex');
    return actual.length === computed.length && timingSafeEqual(actual, computed);
  });
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function customDataOf(data: Record<string, unknown>) {
  return record(data.custom_data) ?? record(data.customData);
}

function statusOf(eventType: string, data: Record<string, unknown>): DbStatus {
  if (eventType === 'subscription.canceled') return 'canceled';
  // transaction.completed describes the transaction, not necessarily the
  // subscription lifecycle. The caller preserves an existing trialing row.
  if (eventType === 'transaction.completed') return 'active';
  const status = stringValue(data.status);
  if (status === 'trialing' || status === 'active' || status === 'past_due' || status === 'canceled' || status === 'unpaid') return status;
  if (status === 'paused') return 'past_due';
  return 'active';
}

function addDays(value: string, days: number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return new Date(Date.now() + days * 86400000).toISOString();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

function periodOf(data: Record<string, unknown>, status: DbStatus) {
  const item = record(Array.isArray(data.items) ? data.items[0] : null);
  const period = record(data.current_billing_period)
    ?? record(data.current_period)
    ?? record(data.billing_period);
  const startedAt = stringValue(data.started_at)
    ?? stringValue(data.startedAt)
    ?? stringValue(data.created_at)
    ?? stringValue(data.createdAt)
    ?? new Date().toISOString();
  const nextBilledAt = stringValue(data.next_billed_at)
    ?? stringValue(data.nextBilledAt)
    ?? stringValue(item?.next_billed_at)
    ?? stringValue(item?.nextBilledAt);
  const firstBilledAt = stringValue(data.first_billed_at)
    ?? stringValue(data.firstBilledAt);
  const trialDates = record(data.trial_dates) ?? record(item?.trial_dates);
  const trialEnd = stringValue(trialDates?.ends_at) ?? stringValue(trialDates?.endsAt);
  const start = stringValue(period?.starts_at)
    ?? stringValue(period?.startsAt)
    ?? startedAt;
  const end = stringValue(period?.ends_at)
    ?? stringValue(period?.endsAt)
    ?? (status === 'trialing' ? nextBilledAt : null)
    ?? firstBilledAt
    ?? addDays(start, 30);
  return {
    start,
    end,
    trialEnd: status === 'trialing' ? trialEnd ?? nextBilledAt ?? end : null,
  };
}

function priceAndProductOf(data: Record<string, unknown>) {
  const items = Array.isArray(data.items) ? data.items : [];
  const item = record(items[0]);
  const price = record(item?.price);
  return {
    priceId: stringValue(price?.id) ?? stringValue(item?.price_id),
    productId: stringValue(price?.product_id) ?? stringValue(item?.product_id),
  };
}

async function syncSubscription(eventType: string, data: Record<string, unknown>) {
  const customData = customDataOf(data);
  const clinicCandidate = customData?.clinicId ?? customData?.clinic_id;
  const clinicId = typeof clinicCandidate === 'string' && UUID_PATTERN.test(clinicCandidate) ? clinicCandidate : null;
  if (!clinicId) {
    logEvent('paddle_webhook_missing_clinic_id', { type: eventType, entity_id: stringValue(data.id) }, 'warn');
    return;
  }

  const { priceId, productId } = priceAndProductOf(data);
  const planId = resolvePaddlePlanId({ customData, priceId, productId });
  if (!planId) {
    logEvent('paddle_webhook_unknown_plan', { type: eventType, clinic_id: clinicId, price_id: priceId, product_id: productId }, 'error');
    return;
  }

  const existing = await supabaseAdmin.from('subscriptions').select('id').eq('clinic_id', clinicId).is('deleted_at', null).maybeSingle();
  if (existing.error) throw existing.error;
  let status = statusOf(eventType, data);
  if (eventType === 'transaction.completed' && existing.data) {
    const current = await supabaseAdmin.from('subscriptions').select('status, trial_end').eq('id', existing.data.id).maybeSingle();
    if (current.error) throw current.error;
    if (current.data?.status === 'trialing') status = 'trialing';
  }
  const period = periodOf(data, status);
  const payload = {
    clinic_id: clinicId,
    plan_id: planId,
    billing_status: 'subscription',
    status,
    billing_customer_id: stringValue(data.customer_id),
    current_period_start: period.start,
    current_period_end: period.end,
    trial_end: status === 'trialing' ? period.trialEnd : null,
    cancel_at_period_end: eventType === 'subscription.canceled',
    deleted_at: null,
  };
  const result = existing.data
    ? await supabaseAdmin.from('subscriptions').update(payload).eq('id', existing.data.id)
    : await supabaseAdmin.from('subscriptions').insert(payload);
  if (result.error) throw result.error;
  logEvent('paddle_subscription_synced', { type: eventType, clinic_id: clinicId, plan_id: planId, status });
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  if (!PADDLE_WEBHOOK_SECRET) return NextResponse.json({ error: 'webhook not configured' }, { status: 500 });
  if (!verifyPaddleSignature(rawBody, req.headers.get('paddle-signature'), PADDLE_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 400 });
  }
  let event: Record<string, unknown>;
  try { event = JSON.parse(rawBody) as Record<string, unknown>; } catch { return NextResponse.json({ error: 'invalid payload' }, { status: 400 }); }
  const eventType = stringValue(event.event_type) ?? stringValue(event.type);
  const data = record(event.data);
  if (!eventType || !data) return NextResponse.json({ error: 'invalid event' }, { status: 400 });
  if (new Set(['subscription.created', 'subscription.activated', 'subscription.updated', 'subscription.canceled', 'transaction.completed']).has(eventType)) {
    try { await syncSubscription(eventType, data); } catch (error) {
      logEvent('paddle_webhook_handler_error', { type: eventType, error: error instanceof Error ? error.message : String(error) }, 'error');
      return NextResponse.json({ error: 'handler error' }, { status: 500 });
    }
  }
  return NextResponse.json({ received: true });
}
