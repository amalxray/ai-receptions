import { describe, expect, it, beforeEach, vi } from 'vitest';

const maybeSingle = vi.fn();
const single = vi.fn();
const chain = {
  select: vi.fn(),
  eq: vi.fn(),
  is: vi.fn(),
  maybeSingle,
  upsert: vi.fn(),
  single,
};
for (const method of [chain.select, chain.eq, chain.is, chain.upsert]) method.mockReturnValue(chain);

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: vi.fn(() => chain) } }));
vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

describe('push subscription patient binding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    single.mockResolvedValue({ data: { id: 'subscription-1', is_active: true }, error: null });
  });

  const validRequest = (extra: Record<string, unknown> = {}) => new Request('http://localhost/api/public/push/subscribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      clinic_id: '11111111-1111-1111-1111-111111111111',
      appointment_id: '33333333-3333-3333-3333-333333333333',
      subscription: { endpoint: 'https://push.example.test/valid', keys: { p256dh: 'p', auth: 'a' } },
      ...extra,
    }),
  });

  async function postAndRead(extra: Record<string, unknown> = {}) {
    const { POST } = await import('./route');
    const response = await POST(validRequest(extra));
    return { response, body: await response.json() };
  }

  it('rejects browser-supplied patient_id', async () => {
    const { POST } = await import('./route');
    const response = await POST(new Request('http://localhost/api/public/push/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        clinic_id: '11111111-1111-1111-1111-111111111111',
        appointment_id: '33333333-3333-3333-3333-333333333333',
        patient_id: '99999999-9999-9999-9999-999999999999',
        subscription: { endpoint: 'https://push.example.test/1', keys: { p256dh: 'p', auth: 'a' } },
      }),
    }));
    expect(response.status).toBe(400);
  });

  it('binds the subscription to patient_id returned by the appointment query', async () => {
    maybeSingle
      .mockResolvedValueOnce({ data: { id: '11111111-1111-1111-1111-111111111111' }, error: null })
      .mockResolvedValueOnce({ data: { id: '33333333-3333-3333-3333-333333333333', patient_id: '22222222-2222-2222-2222-222222222222' }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const { POST } = await import('./route');
    const response = await POST(new Request('http://localhost/api/public/push/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        clinic_id: '11111111-1111-1111-1111-111111111111',
        appointment_id: '33333333-3333-3333-3333-333333333333',
        subscription: { endpoint: 'https://push.example.test/2', keys: { p256dh: 'p', auth: 'a' } },
      }),
    }));
    expect(response.status).toBe(201);
    expect(chain.upsert).toHaveBeenCalledWith(expect.objectContaining({
      patient_id: '22222222-2222-2222-2222-222222222222',
    }), { onConflict: 'endpoint' });
  });

  it('returns CLINIC_NOT_FOUND when the clinic is absent', async () => {
    maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const { response, body } = await postAndRead();
    expect(response.status).toBe(404);
    expect(body.code).toBe('CLINIC_NOT_FOUND');
  });

  it('returns APPOINTMENT_NOT_FOUND when the appointment is absent', async () => {
    maybeSingle
      .mockResolvedValueOnce({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const { response, body } = await postAndRead();
    expect(response.status).toBe(404);
    expect(body.code).toBe('APPOINTMENT_NOT_FOUND');
  });

  it('returns PATIENT_NOT_LINKED when the appointment has no patient', async () => {
    maybeSingle
      .mockResolvedValueOnce({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null })
      .mockResolvedValueOnce({ data: { id: '33333333-3333-4333-8333-333333333333', patient_id: null }, error: null });
    const { response, body } = await postAndRead();
    expect(response.status).toBe(404);
    expect(body.code).toBe('PATIENT_NOT_LINKED');
  });

  it('returns ENDPOINT_OWNED_BY_OTHER_PATIENT on a patient conflict', async () => {
    maybeSingle
      .mockResolvedValueOnce({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null })
      .mockResolvedValueOnce({ data: { id: '33333333-3333-4333-8333-333333333333', patient_id: '22222222-2222-2222-2222-222222222222' }, error: null })
      .mockResolvedValueOnce({ data: { patient_id: '44444444-4444-4444-8444-444444444444' }, error: null });
    const { response, body } = await postAndRead();
    expect(response.status).toBe(409);
    expect(body.code).toBe('ENDPOINT_OWNED_BY_OTHER_PATIENT');
  });

  it('returns SUBSCRIPTION_DB_ERROR for endpoint lookup and upsert failures', async () => {
    maybeSingle
      .mockResolvedValueOnce({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null })
      .mockResolvedValueOnce({ data: { id: '33333333-3333-4333-8333-333333333333', patient_id: '22222222-2222-2222-2222-222222222222' }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'endpoint lookup failed' } });
    let result = await postAndRead();
    expect(result.response.status).toBe(500);
    expect(result.body.code).toBe('SUBSCRIPTION_DB_ERROR');

    maybeSingle
      .mockResolvedValueOnce({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null })
      .mockResolvedValueOnce({ data: { id: '33333333-3333-4333-8333-333333333333', patient_id: '22222222-2222-2222-2222-222222222222' }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    single.mockResolvedValueOnce({ data: null, error: { message: 'upsert failed' } });
    result = await postAndRead({ subscription: { endpoint: 'https://push.example.test/upsert-error', keys: { p256dh: 'p', auth: 'a' } } });
    expect(result.response.status).toBe(500);
    expect(result.body.code).toBe('SUBSCRIPTION_DB_ERROR');
  });
});
