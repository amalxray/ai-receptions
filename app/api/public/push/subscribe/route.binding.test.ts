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

describe('push subscription patient binding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    single.mockResolvedValue({ data: { id: 'subscription-1', is_active: true }, error: null });
  });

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
});
