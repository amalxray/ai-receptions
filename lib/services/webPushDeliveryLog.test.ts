import { beforeEach, describe, expect, it, vi } from 'vitest';

const insert = vi.fn();

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: vi.fn(() => ({ insert })) },
}));
vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

describe('web push delivery audit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insert.mockResolvedValue({ error: null });
  });

  it('records a patient-specific delivery result without changing existing channels', async () => {
    const { recordWebPushDelivery } = await import('./webPush');

    await recordWebPushDelivery({
      clinicId: '11111111-1111-1111-1111-111111111111',
      patientId: '22222222-2222-2222-2222-222222222222',
      appointmentId: '33333333-3333-3333-3333-333333333333',
      status: 'gone',
      error: 'Push endpoint returned 410',
    });

    expect(insert).toHaveBeenCalledWith({
      clinic_id: '11111111-1111-1111-1111-111111111111',
      patient_id: '22222222-2222-2222-2222-222222222222',
      appointment_id: '33333333-3333-3333-3333-333333333333',
      channel: 'web_push',
      status: 'gone',
      error: 'Push endpoint returned 410',
    });
  });

  it('surfaces delivery-log write failures to the caller', async () => {
    insert.mockResolvedValue({ error: new Error('database unavailable') });
    const { recordWebPushDelivery } = await import('./webPush');

    await expect(recordWebPushDelivery({
      clinicId: '11111111-1111-1111-1111-111111111111',
      patientId: '22222222-2222-2222-2222-222222222222',
      appointmentId: '33333333-3333-3333-3333-333333333333',
      status: 'sent',
    })).rejects.toThrow('database unavailable');
  });
});
