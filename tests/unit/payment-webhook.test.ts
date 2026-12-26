import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHmac } from 'crypto';
import { POST } from '@/app/api/payments/webhook/route';

const SECRET = 'whsec_test_00000000000000000000000000000000';
const RECENT_SESSION_ID = String(Math.floor(Date.now() / 1000) - 60);

// Minimal but honest mock: `from()` returns a self-returning thenable chain so the
// real handler's `.select().eq().is().maybeSingle()`/`update`/`insert` calls resolve.
const mockState = vi.hoisted(() => ({
  existing: null as Record<string, unknown> | null,
  outbox: [] as Record<string, unknown>[],
  clinicSettings: {
    growth_attribution: { source: 'buyer_intent', utm_content: 'after-hours-reception' },
    prospect_identity: { prospect_id: 'prospect-1' },
  },
}));
const purchaseDispatch = vi.hoisted(() => ({ dispatch: vi.fn(async () => 'sent') }));
const acquisition = vi.hoisted(() => ({ record: vi.fn(async () => true) }));
vi.mock('@/lib/analytics/ga4MeasurementProtocol', () => ({
  dispatchVerifiedPurchase: purchaseDispatch.dispatch,
}));
const purchaseContext = vi.hoisted(() => ({
  get: vi.fn(async () => '123456789.987654321'),
  delete: vi.fn(async () => undefined),
}));
vi.mock('@/lib/analytics/ga4PurchaseContext', () => ({
  getGa4PurchaseClientId: purchaseContext.get,
  deleteGa4PurchaseContext: purchaseContext.delete,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn((table: string) => {
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        single: () => resolve(),
        maybeSingle: () => resolve(),
        update: (payload: Record<string, unknown>) => {
          if (table === 'subscriptions') mockState.existing = { ...mockState.existing, ...payload };
          return chain;
        },
        insert: (payload: Record<string, unknown>) => {
          if (table === 'subscriptions') mockState.existing = { ...payload, id: 'sub-1' };
          if (table === 'ga4_purchase_outbox') {
            if (mockState.outbox.some((row) => row.transaction_id === payload.transaction_id)) {
              chain.insertError = { code: '23505', message: 'duplicate transaction' };
            } else {
              mockState.outbox.push(payload);
              chain.insertError = null;
            }
          }
          return chain;
        },
        then: (res: (x: unknown) => void) => res({ data: null, error: chain.insertError ?? null }),
        insertError: null as { code: string; message: string } | null,
      };
      function resolve() {
        if (table === 'clinics') return { data: { settings: mockState.clinicSettings }, error: null };
        return { data: mockState.existing, error: null };
      }
      return chain;
    }),
  },
}));
vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

function sign(raw: string, ts = Math.floor(Date.now() / 1000)) {
  return `t=${ts},v1=${createHmac('sha256', SECRET).update(`${ts}.${raw}`, 'utf8').digest('hex')}`;
}
function buildEvent(paymentStatus = 'paid') {
  return JSON.stringify({
    id: 'evt_test_1',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test_1',
        client_reference_id: 'clinic-demo',
        metadata: { plan_id: 'growth', ga_session_id: RECENT_SESSION_ID },
        customer: 'cus_1',
        subscription: 'sub_1',
        payment_status: paymentStatus,
        amount_total: 6900,
        currency: 'usd',
      },
    },
  });
  vi.mock('@/lib/analytics/growthAcquisitionEvents', () => ({
    recordGrowthAcquisitionEvent: acquisition.record,
  }));
}

describe('Stripe webhook endpoint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_WEBHOOK_SECRET = SECRET;
    mockState.existing = null;
    mockState.outbox = [];
    purchaseDispatch.dispatch.mockReset();
    purchaseDispatch.dispatch.mockResolvedValue('sent');
    purchaseContext.get.mockReset();
    purchaseContext.get.mockResolvedValue('123456789.987654321');
    purchaseContext.delete.mockReset();
    purchaseContext.delete.mockResolvedValue(undefined);
    acquisition.record.mockReset();
    acquisition.record.mockResolvedValue(true);
    delete process.env.NEXT_PUBLIC_GA_ID;
    delete process.env.GA4_MEASUREMENT_PROTOCOL_API_SECRET;
  });

  it('queues a GA4 purchase only after a paid webhook confirms the session', async () => {
    const raw = buildEvent();
    const req = new Request('http://localhost/api/payments/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': sign(raw) },
      body: raw,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(true);
    expect(mockState.outbox).toHaveLength(1);
    expect(mockState.outbox[0]).toMatchObject({
      provider: 'stripe',
      transaction_id: 'cs_test_1',
      value: 69,
      currency: 'USD',
      client_id: '123456789.987654321',
      acquisition_source: 'buyer_intent',
      solution_slug: 'after-hours-reception',
    });
    expect(purchaseDispatch.dispatch).toHaveBeenCalledWith('stripe', 'cs_test_1');
    expect(acquisition.record).toHaveBeenCalledWith(expect.objectContaining({
      type: 'paid_subscription',
      sourceKey: 'paid_subscription:cs_test_1',
      prospectId: 'prospect-1',
      source: 'buyer_intent',
      utmContent: 'after-hours-reception',
      sessionId: RECENT_SESSION_ID,
      metadata: expect.objectContaining({ verified: true }),
    }));
  });

  it('does not queue a purchase for an unpaid checkout session', async () => {
    const raw = buildEvent('unpaid');
    const req = new Request('http://localhost/api/payments/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': sign(raw) },
      body: raw,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockState.outbox).toHaveLength(0);
  });

  it('does not queue a transaction more than once when Stripe retries the webhook', async () => {
    const raw = buildEvent();
    const makeRequest = () => new Request('http://localhost/api/payments/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': sign(raw) },
      body: raw,
    });

    expect((await POST(makeRequest())).status).toBe(200);
    expect((await POST(makeRequest())).status).toBe(200);
    expect(mockState.outbox).toHaveLength(1);
    expect(purchaseDispatch.dispatch).toHaveBeenCalledTimes(2);
  });

  it('returns 400 for an invalid signature', async () => {
    const raw = buildEvent();
    const req = new Request('http://localhost/api/payments/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1234567890,v1=deadbeef' },
      body: raw,
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it('returns 400 for a missing signature header', async () => {
    const raw = buildEvent();
    const req = new Request('http://localhost/api/payments/webhook', { method: 'POST', body: raw });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });
});