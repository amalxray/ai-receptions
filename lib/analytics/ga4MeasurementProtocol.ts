import { logEvent } from '@/lib/server/logging';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  isGa4SessionWithinAttributionWindow,
  normalizeGa4SessionId,
} from '@/lib/analytics/ga4SessionId';

type PurchaseOutboxRow = {
  id: string;
  provider: 'stripe' | 'lahza';
  transaction_id: string;
  client_id: string | null;
  plan_id: string;
  value: number | string;
  currency: string;
  acquisition_source: string | null;
  solution_slug: string | null;
  attempt_count: number;
  lease_token: string;
};

type MeasurementProtocolConfig = {
  measurementId: string;
  apiSecret: string;
};

export type Ga4PurchasePayload = {
  client_id: string;
  events: Array<{
    name: 'purchase';
    params: {
      transaction_id: string;
      value: number;
      currency: string;
      items: Array<{ item_id: string; item_name: string; price: number; quantity: number }>;
      engagement_time_msec: number;
      session_id?: number;
      acquisition_source?: string;
      solution_slug?: string;
    };
  }>;
};

const MAX_ATTEMPTS = 8;

export type PurchaseDispatchStatus =
  | 'sent'
  | 'retry_scheduled'
  | 'not_due'
  | 'blocked'
  | 'failed'
  | 'unconfigured';

function getConfig(): MeasurementProtocolConfig | null {
  const measurementId = process.env.NEXT_PUBLIC_GA_ID?.trim();
  const apiSecret = process.env.GA4_MEASUREMENT_PROTOCOL_API_SECRET?.trim();
  if (!measurementId || !apiSecret) return null;
  if (!/^G-[A-Z0-9]+$/i.test(measurementId)) return null;
  return { measurementId, apiSecret };
}

async function claimPendingRows(
  provider: PurchaseOutboxRow['provider'] | null,
  transactionId: string | null,
  limit: number,
): Promise<PurchaseOutboxRow[]> {
  const { data, error } = await supabaseAdmin.rpc('claim_ga4_purchase_outbox', {
    p_provider: provider,
    p_transaction_id: transactionId,
    p_limit: limit,
  });
  if (error) throw new Error(`GA4_PURCHASE_OUTBOX_CLAIM_FAILED: ${error.message}`);
  if (!Array.isArray(data)) return [];
  return data as PurchaseOutboxRow[];
}

export async function dispatchVerifiedPurchase(
  provider: PurchaseOutboxRow['provider'],
  transactionId: string,
): Promise<PurchaseDispatchStatus> {
  const config = getConfig();
  if (!config) {
    logEvent('ga4_purchase_sender_unconfigured', { reason: 'measurement_id_or_api_secret_missing' }, 'error');
    return 'unconfigured';
  }

  const rows = await claimPendingRows(provider, transactionId, 1);
  if (!rows.length) return 'not_due';
  return dispatchClaimedPurchase(rows[0], config);
}

export async function dispatchPendingVerifiedPurchases(limit = 25): Promise<{
  claimed: number;
  sent: number;
  retryScheduled: number;
  blocked: number;
  failed: number;
  unconfigured: boolean;
}> {
  const config = getConfig();
  if (!config) {
    logEvent('ga4_purchase_sender_unconfigured', { reason: 'measurement_id_or_api_secret_missing' }, 'error');
    return { claimed: 0, sent: 0, retryScheduled: 0, blocked: 0, failed: 0, unconfigured: true };
  }

  const rows = await claimPendingRows(null, null, limit);
  const result = { claimed: rows.length, sent: 0, retryScheduled: 0, blocked: 0, failed: 0, unconfigured: false };
  for (const row of rows) {
    const status = await dispatchClaimedPurchase(row, config);
    if (status === 'sent') result.sent += 1;
    else if (status === 'blocked') result.blocked += 1;
    else if (status === 'retry_scheduled') result.retryScheduled += 1;
    else if (status === 'failed') result.failed += 1;
  }
  return result;
}

export async function validateGa4PurchasePayloadWithDebugEndpoint(payload: Ga4PurchasePayload): Promise<string[]> {
  const config = getConfig();
  if (!config) throw new Error('GA4_MEASUREMENT_PROTOCOL_NOT_CONFIGURED');

  const endpoint = new URL('https://www.google-analytics.com/debug/mp/collect');
  endpoint.searchParams.set('measurement_id', config.measurementId);
  endpoint.searchParams.set('api_secret', config.apiSecret);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`GA4_DEBUG_HTTP_${response.status}`);

  const result: unknown = await response.json();
  if (
    !result ||
    typeof result !== 'object' ||
    !('validationMessages' in result) ||
    !Array.isArray(result.validationMessages)
  ) {
    throw new Error('GA4_DEBUG_RESPONSE_INVALID');
  }
  return result.validationMessages.map((message) =>
    typeof message === 'string'
      ? message
      : JSON.stringify(message),
  );
}

async function dispatchClaimedPurchase(
  purchase: PurchaseOutboxRow,
  config: MeasurementProtocolConfig,
): Promise<PurchaseDispatchStatus> {
  const value = Number(purchase.value);
  const currency = purchase.currency.trim().toUpperCase();
  if (
    !purchase.client_id ||
    !/^\d{1,20}\.\d{1,20}$/.test(purchase.client_id) ||
    !Number.isFinite(value) ||
    value <= 0 ||
    !/^[A-Z]{3}$/.test(currency)
  ) {
    const reason = !purchase.client_id ? 'GA4_CLIENT_ID_MISSING' : 'GA4_PURCHASE_PAYLOAD_INVALID';
    await updateClaim(purchase, {
      status: purchase.client_id ? 'failed' : 'blocked',
      last_error: reason,
      lease_token: null,
      lease_expires_at: null,
    });
    logEvent(purchase.client_id ? 'ga4_purchase_failed' : 'ga4_purchase_blocked', {
      transaction_id: purchase.transaction_id,
      reason,
    }, 'error');
    return purchase.client_id ? 'failed' : 'blocked';
  }

  const sessionId = await getPurchaseSessionId(purchase.transaction_id);
  const payload = buildGa4PurchasePayload({
    clientId: purchase.client_id,
    transactionId: purchase.transaction_id,
    planId: purchase.plan_id,
    value,
    currency,
    acquisitionSource: purchase.acquisition_source,
    solutionSlug: purchase.solution_slug,
    sessionId,
  });
  const endpoint = new URL('https://www.google-analytics.com/mp/collect');
  endpoint.searchParams.set('measurement_id', config.measurementId);
  endpoint.searchParams.set('api_secret', config.apiSecret);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });
  } catch (error) {
    const errorCode = error instanceof Error && error.name === 'TimeoutError'
      ? 'GA4_REQUEST_TIMEOUT'
      : 'GA4_REQUEST_FAILED';
    return await scheduleRetry(purchase, errorCode);
  }

  if (!response.ok) {
    const errorCode = `GA4_HTTP_${response.status}`;
    if (isPermanentClientError(response.status)) {
      await markFailed(purchase, errorCode);
      return 'failed';
    }
    return await scheduleRetry(purchase, errorCode, response.headers.get('retry-after'));
  }

  const { error } = await supabaseAdmin
    .from('ga4_purchase_outbox')
    .update({
      status: 'sent',
      sent_at: new Date().toISOString(),
      last_error: null,
      lease_token: null,
      lease_expires_at: null,
    })
    .eq('id', purchase.id)
    .eq('lease_token', purchase.lease_token);
  if (error) throw new Error(`GA4_PURCHASE_MARK_SENT_FAILED: ${error.message}`);

  logEvent('ga4_purchase_http_delivered', { transaction_id: purchase.transaction_id });
  return 'sent';
}

export function buildGa4PurchasePayload(input: {
  clientId: string;
  transactionId: string;
  planId: string;
  value: number;
  currency: string;
  acquisitionSource: string | null;
  solutionSlug: string | null;
  sessionId?: string | null;
}): Ga4PurchasePayload {
  const sessionId = isGa4SessionWithinAttributionWindow(input.sessionId)
    ? Number(normalizeGa4SessionId(input.sessionId))
    : null;
  return {
    client_id: input.clientId,
    events: [
      {
        name: 'purchase',
        params: {
          transaction_id: input.transactionId,
          value: input.value,
          currency: input.currency,
          items: [
            {
              item_id: input.planId,
              item_name: input.planId,
              price: input.value,
              quantity: 1,
            },
          ],
          engagement_time_msec: 1,
          ...(sessionId ? { session_id: sessionId } : {}),
          ...(input.acquisitionSource ? { acquisition_source: input.acquisitionSource } : {}),
          ...(input.solutionSlug ? { solution_slug: input.solutionSlug } : {}),
        },
      },
    ],
  };
}

async function getPurchaseSessionId(transactionId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from('growth_acquisition_events')
    .select('session_id')
    .eq('source_key', `paid_subscription:${transactionId}`)
    .maybeSingle();
  if (error) {
    logEvent('ga4_purchase_session_lookup_failed', {
      transaction_id: transactionId,
      error: error.message,
    }, 'warn');
    return null;
  }
  return normalizeGa4SessionId(data?.session_id);
}

function isPermanentClientError(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

function getRetryAfterMilliseconds(value: string | null): number | null {
  if (!value) return null;
  if (/^\d+$/.test(value.trim())) {
    const milliseconds = Number(value) * 1000;
    return Number.isFinite(milliseconds) && milliseconds <= 8.64e15 - Date.now()
      ? milliseconds
      : null;
  }
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : null;
}

async function scheduleRetry(
  purchase: PurchaseOutboxRow,
  errorCode: string,
  retryAfter: string | null = null,
): Promise<PurchaseDispatchStatus> {
  if (purchase.attempt_count >= MAX_ATTEMPTS) {
    await markFailed(purchase, errorCode);
    return 'failed';
  }

  const exponentialDelay = Math.min(
    60 * 2 ** Math.min(Math.max(purchase.attempt_count - 1, 0), 8),
    21_600,
  ) * 1000;
  const retryAfterDelay = getRetryAfterMilliseconds(retryAfter) ?? 0;
  const nextAttemptAt = new Date(Date.now() + Math.max(exponentialDelay, retryAfterDelay)).toISOString();
  const { error } = await supabaseAdmin
    .from('ga4_purchase_outbox')
    .update({
      status: 'pending',
      next_attempt_at: nextAttemptAt,
      last_error: errorCode,
      lease_token: null,
      lease_expires_at: null,
    })
    .eq('id', purchase.id)
    .eq('lease_token', purchase.lease_token);
  if (error) {
    logEvent('ga4_purchase_retry_schedule_failed', {
      transaction_id: purchase.transaction_id,
      error: error.message,
    }, 'error');
    throw new Error(`GA4_PURCHASE_RETRY_SCHEDULE_FAILED: ${error.message}`);
  }

  logEvent('ga4_purchase_send_failed', {
    transaction_id: purchase.transaction_id,
    error: errorCode,
  }, 'error');
  return 'retry_scheduled';
}

async function markFailed(purchase: PurchaseOutboxRow, errorCode: string): Promise<void> {
  const { error } = await supabaseAdmin
    .from('ga4_purchase_outbox')
    .update({
      status: 'failed',
      last_error: errorCode,
      lease_token: null,
      lease_expires_at: null,
    })
    .eq('id', purchase.id)
    .eq('lease_token', purchase.lease_token);
  if (error) throw new Error(`GA4_PURCHASE_FINAL_FAILURE_UPDATE_FAILED: ${error.message}`);

  logEvent('ga4_purchase_failed', {
    transaction_id: purchase.transaction_id,
    error: errorCode,
  }, 'error');
}

async function updateClaim(
  purchase: PurchaseOutboxRow,
  values: Record<string, string | null>,
): Promise<void> {
  const { error } = await supabaseAdmin
    .from('ga4_purchase_outbox')
    .update(values)
    .eq('id', purchase.id)
    .eq('lease_token', purchase.lease_token);
  if (error) throw new Error(`GA4_PURCHASE_CLAIM_UPDATE_FAILED: ${error.message}`);
}
