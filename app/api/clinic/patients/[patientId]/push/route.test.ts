import { beforeEach, describe, expect, it, vi } from 'vitest';

const authorizeClinicRequest = vi.fn();
const sendManualPushToPatient = vi.fn();
const maybeSingle = vi.fn();
const chain = { select: vi.fn(), eq: vi.fn(), is: vi.fn(), maybeSingle };
for (const method of [chain.select, chain.eq, chain.is]) method.mockReturnValue(chain);

vi.mock('@/lib/services/clinicAuthorization', () => ({ authorizeClinicRequest }));
vi.mock('@/lib/services/webPush', () => ({ sendManualPushToPatient }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: vi.fn(() => chain) } }));

describe('manual patient web push route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorizeClinicRequest.mockResolvedValue({ authorized: true, role: 'owner' });
    maybeSingle.mockResolvedValue({ data: { id: '22222222-2222-2222-2222-222222222222' }, error: null });
    sendManualPushToPatient.mockResolvedValue({ sent: 1, gone: 0, failed: 0, skipped: 0 });
  });

  const request = (clinicId = '11111111-1111-1111-1111-111111111111') => new Request('http://localhost/api/clinic/patients/22222222-2222-2222-2222-222222222222/push', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ clinic_id: clinicId, title: 'تذكير', body: 'لديك رسالة قصيرة', url: 'https://example.test/portal' }),
  });

  it('denies non-admin clinic roles', async () => {
    authorizeClinicRequest.mockResolvedValue({ authorized: true, role: 'receptionist' });
    const { POST } = await import('./route');
    const response = await POST(request(), { params: { patientId: '22222222-2222-2222-2222-222222222222' } });
    expect(response.status).toBe(403);
    expect(sendManualPushToPatient).not.toHaveBeenCalled();
  });

  it('checks the patient in the authorized clinic and sends the bounded payload', async () => {
    const { POST } = await import('./route');
    const response = await POST(request(), { params: { patientId: '22222222-2222-2222-2222-222222222222' } });
    expect(response.status).toBe(200);
    expect(authorizeClinicRequest).toHaveBeenCalledWith(expect.any(Request), '11111111-1111-1111-1111-111111111111');
    expect(sendManualPushToPatient).toHaveBeenCalledWith({
      clinicId: '11111111-1111-1111-1111-111111111111',
      patientId: '22222222-2222-2222-2222-222222222222',
      payload: { title: 'تذكير', body: 'لديك رسالة قصيرة', url: 'https://example.test/portal' },
    });
  });

  it('accepts missing title and body and applies safe defaults', async () => {
    const { POST } = await import('./route');
    const response = await POST(new Request('http://localhost/api/clinic/patients/22222222-2222-2222-2222-222222222222/push', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clinic_id: '11111111-1111-1111-1111-111111111111' }),
    }), { params: { patientId: '22222222-2222-2222-2222-222222222222' } });
    expect(response.status).toBe(200);
    expect(sendManualPushToPatient).toHaveBeenCalledWith(expect.objectContaining({
      payload: { title: 'تذكير من العيادة', body: 'لديك تحديث بخصوص موعدك', url: undefined },
    }));
  });

  it('returns a clear clinic_id error instead of Invalid notification request for an empty body', async () => {
    const { POST } = await import('./route');
    const response = await POST(new Request('http://localhost/api/clinic/patients/22222222-2222-2222-2222-222222222222/push', {
      method: 'POST',
    }), { params: { patientId: '22222222-2222-2222-2222-222222222222' } });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.code).toBe('CLINIC_ID_REQUIRED');
    expect(body.error).toContain('clinic_id is required');
  });

  it('returns a clear response when no patient subscription exists', async () => {
    sendManualPushToPatient.mockResolvedValue({ sent: 0, gone: 0, failed: 0, skipped: 1 });
    const { POST } = await import('./route');
    const response = await POST(request(), { params: { patientId: '22222222-2222-2222-2222-222222222222' } });
    expect(response.status).toBe(404);
    expect((await response.json()).error).toContain('لا يوجد اشتراك');
  });
});
