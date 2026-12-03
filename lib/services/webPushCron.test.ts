import { beforeEach, describe, expect, it, vi } from 'vitest';

const from = vi.fn();
const sendReminderToPatient = vi.fn();
const logEvent = vi.fn();
const queryCalls: Array<{ method: string; args: unknown[] }> = [];

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from } }));
vi.mock('@/lib/services/webPush', () => ({ sendReminderToPatient }));
vi.mock('@/lib/server/logging', () => ({ logEvent }));

function chain(result: { data?: unknown; error?: unknown }) {
  const value: Record<string, any> = {};
  for (const method of ['select', 'eq', 'in', 'not', 'gte', 'lt', 'order', 'limit']) {
    value[method] = vi.fn((...args: unknown[]) => {
      queryCalls.push({ method, args });
      return value;
    });
  }
  value.maybeSingle = vi.fn(async () => result);
  value.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return value;
}

describe('automatic web push reminders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryCalls.length = 0;
    sendReminderToPatient.mockResolvedValue({ sent: 1, expired: 0 });
  });

  it('sends a due patient reminder and skips an already audited appointment', async () => {
    const now = new Date('2026-12-03T00:00:00.000Z');
    from
      .mockReturnValueOnce(chain({ data: [{ clinic_id: 'clinic-1', web_push_reminder_hours_before: 24 }], error: null }))
      .mockReturnValueOnce(chain({ data: [
        { id: 'appointment-1', clinic_id: 'clinic-1', patient_id: 'patient-1', scheduled_at: '2026-12-03T23:55:00.000Z', service: 'Checkup' },
        { id: 'appointment-2', clinic_id: 'clinic-1', patient_id: 'patient-2', scheduled_at: '2026-12-03T23:58:00.000Z', service: 'Cleaning' },
      ], error: null }))
      .mockReturnValueOnce(chain({ data: null, error: null }))
      .mockReturnValueOnce(chain({ data: { id: 'log-2' }, error: null }));

    const { processWebPushReminders } = await import('./webPushCron');
    const result = await processWebPushReminders({ now });

    expect(sendReminderToPatient).toHaveBeenCalledWith('patient-1', expect.objectContaining({ id: 'appointment-1' }));
    expect(sendReminderToPatient).toHaveBeenCalledTimes(1);
    expect(queryCalls).toContainEqual({ method: 'gte', args: ['scheduled_at', '2026-12-03T23:45:00.000Z'] });
    expect(queryCalls).toContainEqual({ method: 'lt', args: ['scheduled_at', '2026-12-04T00:00:00.000Z'] });
    expect(result).toMatchObject({ clinics: 1, appointments: 1, skipped: 1 });
  });
});
