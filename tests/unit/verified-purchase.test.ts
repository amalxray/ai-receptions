import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  clinicSettings: {
    growth_attribution: {
      source: 'buyer_intent',
      utm_content: 'after-hours-reception',
      utm_campaign: 'clinic-growth',
    },
  },
  purchaseSessionId: null as string | null,
  inserts: [] as Record<string, unknown>[],
  insertError: null as { code: string; message: string } | null,
  claimedRows: [] as Array<Record<string, unknown>>,
  claimError: null as { message: string } | null,
  updates: [] as Record<string, unknown>[],
  rpcCalls: 0,
  rpcParams: [] as Array<Record<string, unknown>>,
  atomicClaim: false,
  atomicClaimUsed: false,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const chain: Record<string, (...args: unknown[]) => unknown> = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data: table === 'clinics'
            ? { settings: state.clinicSettings }
            : { session_id: state.purchaseSessionId },
          error: null,
        }),
        insert: async (payload: Record<string, unknown>) => {
          if (state.insertError) return { error: state.insertError };
          state.inserts.push(payload);
          return { error: null };
        },
        update: (payload: Record<string, unknown>) => {
          state.updates.push(payload);
          return chain;
        },
        then: (resolve: (result: { error: null }) => unknown) =>
          Promise.resolve({ error: null }).then(resolve),
      };
      return chain;
    },
    rpc: async (_name: string, params: Record<string, unknown>) => {
      state.rpcCalls += 1;
      state.rpcParams.push(params);
      if (state.atomicClaim) {
        if (state.atomicClaimUsed) return { data: [], error: state.claimError };
        state.atomicClaimUsed = true;
      }
      return { data: state.claimedRows, error: state.claimError };
    },
  },
}));

import { enqueueVerifiedPurchase } from '@/lib/analytics/verifiedPurchase';
import {
  buildGa4PurchasePayload,
  dispatchVerifiedPurchase,
  validateGa4PurchasePayloadWithDebugEndpoint,
} from '@/lib/analytics/ga4MeasurementProtocol';

function purchaseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'outbox-1',
    transaction_id: 'cs_test_confirmed',
    client_id: '123456789.987654321',
    plan_id: 'advanced',
    value: 69,
    currency: 'USD',
    acquisition_source: 'buyer_intent',
    solution_slug: 'after-hours-reception',
    attempt_count: 1,
    lease_token: 'lease-1',
    ...overrides,
  };
}

describe('webhook-confirmed GA4 purchase outbox', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let originalMeasurementId: string | undefined;
  let originalApiSecret: string | undefined;

  beforeEach(() => {
    originalMeasurementId = process.env.NEXT_PUBLIC_GA_ID;
    originalApiSecret = process.env.GA4_MEASUREMENT_PROTOCOL_API_SECRET;
    state.inserts = [];
    state.insertError = null;
    state.purchaseSessionId = null;
    state.claimedRows = [];
    state.claimError = null;
    state.updates = [];
    state.rpcCalls = 0;
    state.rpcParams = [];
    state.atomicClaim = false;
    state.atomicClaimUsed = false;
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    process.env.NEXT_PUBLIC_GA_ID = 'G-TEST123';
    process.env.GA4_MEASUREMENT_PROTOCOL_API_SECRET = 'test-secret';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalMeasurementId === undefined) delete process.env.NEXT_PUBLIC_GA_ID;
    else process.env.NEXT_PUBLIC_GA_ID = originalMeasurementId;
    if (originalApiSecret === undefined) delete process.env.GA4_MEASUREMENT_PROTOCOL_API_SECRET;
    else process.env.GA4_MEASUREMENT_PROTOCOL_API_SECRET = originalApiSecret;
  });

  it('stores the paid amount, GA client ID, and safe buyer-intent attribution', async () => {
    await enqueueVerifiedPurchase({
      provider: 'stripe',
      transactionId: 'cs_test_confirmed',
      clinicId: '11111111-1111-1111-1111-111111111111',
      planId: 'advanced',
      amountMinor: 6900,
      currency: 'usd',
      clientId: '123456789.987654321',
    });

    expect(state.inserts[0]).toMatchObject({
      provider: 'stripe',
      transaction_id: 'cs_test_confirmed',
      value: 69,
      currency: 'USD',
      client_id: '123456789.987654321',
      acquisition_source: 'buyer_intent',
      solution_slug: 'after-hours-reception',
    });
    expect(state.inserts[0]).not.toHaveProperty('email');
    expect(state.inserts[0]).not.toHaveProperty('utm_campaign');
  });

  it('does not trust arbitrary attribution content as a solution identifier', async () => {
    state.clinicSettings.growth_attribution.utm_content = 'patient@example.com';

    await enqueueVerifiedPurchase({
      provider: 'lahza',
      transactionId: 'sub-test-reference',
      clinicId: '11111111-1111-1111-1111-111111111111',
      planId: 'advanced',
      amountMinor: 6900,
      currency: 'usd',
      clientId: '123456789.987654321',
    });

    expect(state.inserts[0].solution_slug).toBeNull();
  });

  it('converts three-decimal currencies without changing the recorded currency', async () => {
    await enqueueVerifiedPurchase({
      provider: 'lahza',
      transactionId: 'sub-jod-reference',
      clinicId: '11111111-1111-1111-1111-111111111111',
      planId: 'advanced',
      amountMinor: 69000,
      currency: 'jod',
      clientId: '123456789.987654321',
    });

    expect(state.inserts[0]).toMatchObject({ value: 69, currency: 'JOD' });
  });

  it('keeps duplicate transactions to one outbox row', async () => {
    const transaction = {
      provider: 'stripe' as const,
      transactionId: 'cs_test_confirmed',
      clinicId: '11111111-1111-1111-1111-111111111111',
      planId: 'advanced',
      amountMinor: 6900,
      currency: 'usd',
      clientId: '123456789.987654321',
    };
    expect(await enqueueVerifiedPurchase(transaction)).toBe(true);

    state.insertError = { code: '23505', message: 'duplicate transaction' };
    expect(await enqueueVerifiedPurchase(transaction)).toBe(false);
    expect(state.inserts.filter((row) => row.transaction_id === transaction.transactionId)).toHaveLength(1);
  });

  it('sends the purchase to the collection endpoint after a successful HTTP response', async () => {
    state.claimedRows = [purchaseRow()];
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('sent');

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.pathname).toBe('/mp/collect');
    expect(url.pathname).not.toContain('/debug/');
    expect(url.searchParams.get('measurement_id')).toBe('G-TEST123');
    expect(url.searchParams.get('api_secret')).toBe('test-secret');
    const body = JSON.parse(String(init.body)) as {
      client_id: string;
      events: Array<{ name: string; params: Record<string, unknown> }>;
    };
    expect(body.client_id).toBe('123456789.987654321');
    expect(body.events[0]).toMatchObject({
      name: 'purchase',
      params: {
        transaction_id: 'cs_test_confirmed',
        value: 69,
        currency: 'USD',
        acquisition_source: 'buyer_intent',
        solution_slug: 'after-hours-reception',
      },
    });
    expect(body.events[0].params).not.toHaveProperty('email');
    expect(body.events[0].params).not.toHaveProperty('phone');
    expect(body.events[0].params).not.toHaveProperty('clinic_id');
    expect(state.updates[0]).toMatchObject({ status: 'sent', sent_at: expect.any(String) });
  });

  it('associates a recent session from the paid-subscription acquisition event', async () => {
    const recentSessionId = String(Math.floor(Date.now() / 1000) - 60);
    state.purchaseSessionId = recentSessionId;
    state.claimedRows = [purchaseRow()];
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('sent');

    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    const payload = JSON.parse(String(init.body));
    expect(payload.events[0].params.session_id).toBe(Number(recentSessionId));
  });

  it('does not send a missing or expired session as a purchase attribution', async () => {
    state.purchaseSessionId = String(Math.floor(Date.now() / 1000) - 24 * 60 * 60 - 1);
    state.claimedRows = [purchaseRow()];
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('sent');

    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    const payload = JSON.parse(String(init.body));
    expect(payload.events[0].params).not.toHaveProperty('session_id');
  });

  it('does not send a transaction already marked as sent again', async () => {
    state.claimedRows = [purchaseRow()];
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('sent');
    state.claimedRows = [];
    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('not_due');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('leaves GA4 failures pending with a scheduled retry', async () => {
    state.claimedRows = [purchaseRow()];
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('retry_scheduled');

    expect(state.updates[0]).toMatchObject({
      status: 'pending',
      last_error: 'GA4_HTTP_503',
      lease_token: null,
      lease_expires_at: null,
    });
    expect(Date.parse(String(state.updates[0].next_attempt_at))).toBeGreaterThan(Date.now());
  });

  it('blocks malformed or absent GA client IDs without sending any event', async () => {
    state.claimedRows = [purchaseRow({ client_id: null })];

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('blocked');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.updates[0]).toMatchObject({ status: 'blocked', last_error: 'GA4_CLIENT_ID_MISSING' });
  });

  it('can retry a failed send and mark the same transaction sent', async () => {
    state.claimedRows = [purchaseRow()];
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('retry_scheduled');
    state.claimedRows = [purchaseRow({ attempt_count: 2, lease_token: 'lease-2' })];
    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('sent');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(state.updates.map((update) => update.status)).toEqual(['pending', 'sent']);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).events[0].params.transaction_id)
      .toBe(JSON.parse(String(fetchMock.mock.calls[1][1].body)).events[0].params.transaction_id);
  });

  it('does not claim or send while the Measurement Protocol secret is missing', async () => {
    delete process.env.GA4_MEASUREMENT_PROTOCOL_API_SECRET;

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('unconfigured');
    expect(state.rpcCalls).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('retries network timeouts with an increasing backoff', async () => {
    state.claimedRows = [purchaseRow({ attempt_count: 2 })];
    fetchMock.mockRejectedValue(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
    const before = Date.now();

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('retry_scheduled');

    expect(state.updates[0]).toMatchObject({ status: 'pending', last_error: 'GA4_REQUEST_TIMEOUT' });
    expect(Date.parse(String(state.updates[0].next_attempt_at))).toBeGreaterThanOrEqual(before + 120_000);
  });

  it('retries network errors with a scheduled backoff', async () => {
    state.claimedRows = [purchaseRow()];
    fetchMock.mockRejectedValue(new Error('connection reset'));

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('retry_scheduled');

    expect(state.updates[0]).toMatchObject({ status: 'pending', last_error: 'GA4_REQUEST_FAILED' });
    expect(Date.parse(String(state.updates[0].next_attempt_at))).toBeGreaterThan(Date.now());
  });

  it('honors a numeric Retry-After value for HTTP 429', async () => {
    state.claimedRows = [purchaseRow({ attempt_count: 1 })];
    fetchMock.mockResolvedValue(new Response(null, {
      status: 429,
      headers: { 'Retry-After': '120' },
    }));
    const before = Date.now();

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('retry_scheduled');

    expect(state.updates[0].last_error).toBe('GA4_HTTP_429');
    expect(Date.parse(String(state.updates[0].next_attempt_at))).toBeGreaterThanOrEqual(before + 120_000);
  });

  it('honors an HTTP-date Retry-After value', async () => {
    state.claimedRows = [purchaseRow({ attempt_count: 1 })];
    const retryAt = new Date(Date.now() + 180_000);
    fetchMock.mockResolvedValue(new Response(null, {
      status: 503,
      headers: { 'Retry-After': retryAt.toUTCString() },
    }));

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('retry_scheduled');

    expect(Date.parse(String(state.updates[0].next_attempt_at))).toBeGreaterThanOrEqual(retryAt.getTime() - 1000);
  });

  it('marks non-retryable HTTP 4xx responses failed without rescheduling', async () => {
    state.claimedRows = [purchaseRow()];
    fetchMock.mockResolvedValue(new Response(null, { status: 400 }));

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('failed');

    expect(state.updates[0]).toMatchObject({ status: 'failed', last_error: 'GA4_HTTP_400' });
    expect(state.updates[0]).not.toHaveProperty('next_attempt_at');
  });

  it('marks the eighth failed attempt terminally failed', async () => {
    state.claimedRows = [purchaseRow({ attempt_count: 8 })];
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));

    await expect(dispatchVerifiedPurchase('stripe', 'cs_test_confirmed')).resolves.toBe('failed');

    expect(state.updates[0]).toMatchObject({ status: 'failed', last_error: 'GA4_HTTP_503' });
    expect(state.updates[0]).not.toHaveProperty('next_attempt_at');
  });

  it('sends at most once when two dispatchers race to claim the same provider transaction', async () => {
    state.claimedRows = [purchaseRow()];
    state.atomicClaim = true;
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    const results = await Promise.all([
      dispatchVerifiedPurchase('stripe', 'cs_test_confirmed'),
      dispatchVerifiedPurchase('stripe', 'cs_test_confirmed'),
    ]);

    expect(results.sort()).toEqual(['not_due', 'sent']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(state.rpcParams).toEqual([
      { p_provider: 'stripe', p_transaction_id: 'cs_test_confirmed', p_limit: 1 },
      { p_provider: 'stripe', p_transaction_id: 'cs_test_confirmed', p_limit: 1 },
    ]);
  });

  it('validates the generated event payload through GA4 debug/mp/collect without using it for delivery', async () => {
    const payload = buildGa4PurchasePayload({
      clientId: '123456789.987654321',
      transactionId: 'cs_debug_validation',
      planId: 'advanced',
      value: 69,
      currency: 'USD',
      acquisitionSource: 'buyer_intent',
      solutionSlug: 'after-hours-reception',
    });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ validationMessages: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));

    await expect(validateGa4PurchasePayloadWithDebugEndpoint(payload)).resolves.toEqual([]);

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.pathname).toBe('/debug/mp/collect');
    expect(JSON.parse(String(init.body))).toEqual(payload);
  });

  it('limits transaction deduplication to the provider and transaction ID pair', async () => {
    const transaction = {
      provider: 'stripe' as const,
      transactionId: 'shared-reference',
      clinicId: '11111111-1111-1111-1111-111111111111',
      planId: 'advanced',
      amountMinor: 6900,
      currency: 'usd',
      clientId: '123456789.987654321',
    };

    await enqueueVerifiedPurchase(transaction);
    await enqueueVerifiedPurchase({ ...transaction, provider: 'lahza' });

    expect(state.inserts.filter((row) => row.transaction_id === 'shared-reference')).toHaveLength(2);
  });
});
