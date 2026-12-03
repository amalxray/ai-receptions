import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendNotification = vi.fn();
const setVapidDetails = vi.fn();
const markInactive = vi.fn();

vi.mock('web-push', () => ({ default: { sendNotification, setVapidDetails } }));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn(() => ({ update: vi.fn(() => ({ eq: markInactive })) })),
  },
}));
vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

describe('web push delivery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.VAPID_SUBJECT = 'mailto:test@example.com';
    process.env.VAPID_PUBLIC_KEY = 'public';
    process.env.VAPID_PRIVATE_KEY = 'private';
    markInactive.mockResolvedValue({ error: null });
  });

  it('sends a JSON payload with VAPID configuration', async () => {
    sendNotification.mockResolvedValue({});
    const { sendPushToSubscription } = await import('./webPush');

    await sendPushToSubscription({ endpoint: 'https://push.example.test/1', p256dh: 'p256dh', auth: 'auth' }, { title: 'Reminder', body: 'Tomorrow' });

    expect(setVapidDetails).toHaveBeenCalledWith('mailto:test@example.com', 'public', 'private');
    expect(sendNotification).toHaveBeenCalledWith(
      { endpoint: 'https://push.example.test/1', keys: { p256dh: 'p256dh', auth: 'auth' } },
      JSON.stringify({ title: 'Reminder', body: 'Tomorrow' })
    );
  });

  it('deactivates expired subscriptions after a 410 response', async () => {
    sendNotification.mockRejectedValue(Object.assign(new Error('gone'), { statusCode: 410 }));
    const { sendPushToSubscription } = await import('./webPush');

    await expect(sendPushToSubscription({ endpoint: 'https://push.example.test/expired', p256dh: 'p256dh', auth: 'auth' }, { title: 'Reminder', body: 'Tomorrow' })).rejects.toMatchObject({ statusCode: 410 });
    expect(markInactive).toHaveBeenCalledWith('endpoint', 'https://push.example.test/expired');
  });
});
