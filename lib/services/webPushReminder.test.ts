import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sendNotification: vi.fn(),
  setVapidDetails: vi.fn(),
  subscriptions: [{ id: 'subscription-1', endpoint: 'https://push.example.test/1', p256dh: 'public-key', auth: 'auth-key' }],
  deliveryLog: [] as Array<Record<string, unknown>>,
  filters: [] as Array<[string, unknown]>,
}));

vi.mock('web-push', () => ({
  default: {
    sendNotification: mocks.sendNotification,
    setVapidDetails: mocks.setVapidDetails,
  },
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from(table: string) {
      if (table === 'push_subscriptions') {
        return {
          select() {
            const query = {
              eq(column: string, value: unknown) {
                mocks.filters.push([column, value]);
                return query;
              },
              then(resolve: (result: unknown) => unknown) {
                return Promise.resolve({ data: mocks.subscriptions, error: null }).then(resolve);
              },
            };
            return query;
          },
          update() {
            return { eq: vi.fn().mockResolvedValue({ error: null }) };
          },
        };
      }

      return {
        insert(row: Record<string, unknown>) {
          mocks.deliveryLog.push(row);
          return Promise.resolve({ error: null });
        },
      };
    },
  },
}));

vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

describe('automatic patient Web Push reminders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.deliveryLog.length = 0;
    mocks.filters.length = 0;
    mocks.subscriptions = [{ id: 'subscription-1', endpoint: 'https://push.example.test/1', p256dh: 'public-key', auth: 'auth-key' }];
    process.env.VAPID_SUBJECT = 'mailto:test@example.com';
    process.env.VAPID_PUBLIC_KEY = 'public-key';
    process.env.VAPID_PRIVATE_KEY = 'private-key';
    mocks.sendNotification.mockResolvedValue({});
  });

  it('sends an appointment payload to active patient subscriptions and records success', async () => {
    const { sendReminderToPatient } = await import('./webPush');

    await expect(sendReminderToPatient('patient-1', {
      id: 'appointment-1',
      clinic_id: 'clinic-1',
      scheduled_at: '2026-12-04T00:00:00.000Z',
      service: 'Checkup',
    })).resolves.toEqual({ sent: 1, expired: 0 });

    expect(mocks.filters).toContainEqual(['patient_id', 'patient-1']);
    expect(mocks.filters).toContainEqual(['clinic_id', 'clinic-1']);
    expect(mocks.filters).toContainEqual(['is_active', true]);
    const payload = JSON.parse(mocks.sendNotification.mock.calls[0][1]);
    expect(payload).toMatchObject({ title: 'تذكير بالموعد', url: '/portal', tag: 'appointment-reminder-appointment-1' });
    expect(payload.body).toContain('Checkup');
    expect(mocks.deliveryLog).toHaveLength(1);
    expect(mocks.deliveryLog[0]).toMatchObject({
      clinic_id: 'clinic-1',
      patient_id: 'patient-1',
      appointment_id: 'appointment-1',
      status: 'sent',
    });
  });

  it('records an expired subscription as gone', async () => {
    mocks.sendNotification.mockRejectedValue(Object.assign(new Error('subscription expired'), { statusCode: 410 }));
    const { sendReminderToPatient } = await import('./webPush');

    await expect(sendReminderToPatient('patient-1', {
      id: 'appointment-1',
      clinic_id: 'clinic-1',
    })).resolves.toEqual({ sent: 0, expired: 1 });

    expect(mocks.deliveryLog[0]).toMatchObject({ appointment_id: 'appointment-1', status: 'gone' });
  });
});
