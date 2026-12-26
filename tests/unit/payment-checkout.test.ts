import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/payments/checkout/route';

// The checkout route requires authorization + no Stripe key, so we verify:
// 1) free/trial plans are rejected (no payment), 2) paid plan returns 503 not
// configured, 3) invalid plan returns 400.

const mockAuth = vi.hoisted(() => ({ authorizeClinicRequest: vi.fn(), roleDenied: vi.fn(() => null), ADMIN_ROLES: ['owner','manager'], DATA_ROLES: ['owner','manager','doctor','receptionist','staff'] }));
vi.mock('@/lib/services/clinicAuthorization', () => mockAuth);
const paymentMocks = vi.hoisted(() => ({
  resolveCheckoutPlan: vi.fn(),
  createCheckoutSession: vi.fn(),
  getStripeConfig: vi.fn(),
  getGa4ClientIdFromRequest: vi.fn(() => null),
  storeGa4PurchaseContext: vi.fn(),
}));
vi.mock('@/lib/subscription/planCatalog', () => ({
  resolveCheckoutPlan: paymentMocks.resolveCheckoutPlan,
}));
vi.mock('@/lib/payments/stripe', () => ({
  createCheckoutSession: paymentMocks.createCheckoutSession,
  getStripeConfig: paymentMocks.getStripeConfig,
}));
vi.mock('@/lib/analytics/ga4ClientId', () => ({
  getGa4ClientIdFromRequest: paymentMocks.getGa4ClientIdFromRequest,
}));
vi.mock('@/lib/analytics/ga4PurchaseContext', () => ({
  storeGa4PurchaseContext: paymentMocks.storeGa4PurchaseContext,
}));
const database = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: database }));
vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

const CID = '11111111-1111-1111-1111-111111111111';
const RECENT_SESSION_ID = String(Math.floor(Date.now() / 1000) - 60);

function makeReq(body: unknown) {
  return new Request(`http://localhost/api/payments/checkout?clinic_id=${CID}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Checkout API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = '';
    database.from.mockReset();
    paymentMocks.createCheckoutSession.mockReset();
    paymentMocks.getGa4ClientIdFromRequest.mockReset();
    paymentMocks.getGa4ClientIdFromRequest.mockReturnValue(null);
    paymentMocks.storeGa4PurchaseContext.mockReset();
    paymentMocks.resolveCheckoutPlan.mockImplementation(async (planId: string) => ({
      plan: { id: planId, pricePerMonth: planId === 'free_trial' ? 0 : 69, currency: 'usd' },
      priceId: planId === 'free_trial' ? null : 'price_test_advanced',
      interval: planId === 'free_trial' ? 'trial' : 'month',
    }));
    paymentMocks.getStripeConfig.mockReturnValue({ mode: 'unconfigured' });
    mockAuth.authorizeClinicRequest.mockResolvedValue({ authorized: true, user: { id: 'u1' }, role: 'owner' });
  });

  it('rejects a free plan (no payment)', async () => {
    const res = await POST(makeReq({ plan_id: 'free_trial' }));
    expect(res.status).toBe(400);
  });

  it('returns 503 PAYMENT_NOT_CONFIGURED for a paid plan with no Stripe key', async () => {
    delete process.env.STRIPE_SECRET_KEY;
    const res = await POST(makeReq({ plan_id: 'advanced' }));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe('PAYMENT_NOT_CONFIGURED');
  });

  it('returns 403 when not authorized', async () => {
    mockAuth.authorizeClinicRequest.mockResolvedValue({ authorized: false, status: 403 });
    const res = await POST(makeReq({ plan_id: 'advanced' }));
    expect(res.status).toBe(403);
  });

  it('returns 400 for an invalid plan id', async () => {
    const res = await POST(makeReq({ plan_id: 'nope' }));
    expect(res.status).toBe(400);
  });

  it('passes a consenting GA4 session ID into Stripe checkout metadata', async () => {
    const chain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'is', 'insert', 'update']) {
      chain[method] = vi.fn(() => chain);
    }
    chain.maybeSingle = vi.fn(async () => ({ data: null, error: null }));
    chain.then = (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ error: null }).then(resolve);
    database.from.mockReturnValue(chain);
    paymentMocks.getStripeConfig.mockReturnValue({ mode: 'test' });
    paymentMocks.createCheckoutSession.mockResolvedValue({
      id: 'cs_test_1',
      url: 'https://checkout.stripe.test/session',
    });

    const res = await POST(makeReq({
      plan_id: 'advanced',
      analytics_consent: true,
      ga_client_id: '123456789.987654321',
      ga_session_id: RECENT_SESSION_ID,
    }));

    expect(res.status).toBe(200);
    expect(paymentMocks.createCheckoutSession).toHaveBeenCalledWith(expect.objectContaining({
      metadata: {
        plan_id: 'advanced',
        clinic_id: CID,
        billing_interval: 'month',
        ga_session_id: RECENT_SESSION_ID,
      },
    }));
    expect(paymentMocks.storeGa4PurchaseContext).toHaveBeenCalledWith(
      'stripe',
      'cs_test_1',
      '123456789.987654321',
    );
  });

  it('does not read or forward GA identifiers without consent', async () => {
    const chain: Record<string, any> = {};
    for (const method of ['select', 'eq', 'is', 'insert', 'update']) {
      chain[method] = vi.fn(() => chain);
    }
    chain.maybeSingle = vi.fn(async () => ({ data: null, error: null }));
    chain.then = (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ error: null }).then(resolve);
    database.from.mockReturnValue(chain);
    paymentMocks.getStripeConfig.mockReturnValue({ mode: 'test' });
    paymentMocks.createCheckoutSession.mockResolvedValue({
      id: 'cs_test_no_consent',
      url: 'https://checkout.stripe.test/session',
    });

    const res = await POST(makeReq({
      plan_id: 'advanced',
      analytics_consent: false,
      ga_client_id: '123456789.987654321',
      ga_session_id: RECENT_SESSION_ID,
    }));

    expect(res.status).toBe(200);
    expect(paymentMocks.getGa4ClientIdFromRequest).not.toHaveBeenCalled();
    expect(paymentMocks.storeGa4PurchaseContext).toHaveBeenCalledWith('stripe', 'cs_test_no_consent', null);
    expect(paymentMocks.createCheckoutSession).toHaveBeenCalledWith(expect.objectContaining({
      metadata: {
        plan_id: 'advanced',
        clinic_id: CID,
        billing_interval: 'month',
      },
    }));
  });
});