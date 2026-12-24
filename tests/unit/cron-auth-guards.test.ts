import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  syncGoogleCalendarAppointment: vi.fn(),
  processNotificationQueueWithDispatcher: vi.fn(),
  dispatchPendingVerifiedPurchases: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }));
vi.mock('@/lib/services/googleCalendarSync', () => ({ syncGoogleCalendarAppointment: mocks.syncGoogleCalendarAppointment }));
vi.mock('@/lib/communications/dispatcher', () => ({ processNotificationQueueWithDispatcher: mocks.processNotificationQueueWithDispatcher }));
vi.mock('@/lib/analytics/ga4MeasurementProtocol', () => ({ dispatchPendingVerifiedPurchases: mocks.dispatchPendingVerifiedPurchases }));
vi.mock('@/lib/server/logging', () => ({ logEvent: mocks.logEvent }));

import { GET as googleCalendarGet } from '@/app/api/cron/google-calendar-sync/route';
import { GET as notificationsGet } from '@/app/api/cron/notifications/route';
import { GET as purchaseOutboxGet } from '@/app/api/cron/ga4-purchase-outbox/route';
import { GET as expireInvitationsGet } from '@/app/api/cron/expire-invitations/route';
import { GET as generateArticlesGet } from '@/app/api/cron/generate-articles/route';
import { GET as storageUsageGet } from '@/app/api/cron/storage-usage-alerts/route';

const handlers = [
  googleCalendarGet,
  notificationsGet,
  purchaseOutboxGet,
  expireInvitationsGet,
  generateArticlesGet,
  storageUsageGet,
];

function request(authorization?: string): Request {
  return new Request('http://localhost/api/cron/test', {
    headers: authorization ? { authorization } : undefined,
  });
}

describe('side-effecting Cron authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = 'test-secret';

    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
    };
    mocks.from.mockReturnValue(query);
    mocks.rpc.mockResolvedValue({ data: 0, error: null });
    mocks.processNotificationQueueWithDispatcher.mockResolvedValue([]);
    mocks.dispatchPendingVerifiedPurchases.mockResolvedValue({ processed: 0 });
  });

  it('does no work when CRON_SECRET is missing', async () => {
    delete process.env.CRON_SECRET;

    for (const handler of handlers) {
      const response = await handler(request('Bearer test-secret'));
      expect(response.status).toBe(503);
    }

    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.syncGoogleCalendarAppointment).not.toHaveBeenCalled();
    expect(mocks.processNotificationQueueWithDispatcher).not.toHaveBeenCalled();
    expect(mocks.dispatchPendingVerifiedPurchases).not.toHaveBeenCalled();
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it('rejects requests with an invalid secret before doing work', async () => {
    for (const handler of handlers) {
      const response = await handler(request('Bearer wrong-secret'));
      expect(response.status).toBe(401);
    }

    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.syncGoogleCalendarAppointment).not.toHaveBeenCalled();
    expect(mocks.processNotificationQueueWithDispatcher).not.toHaveBeenCalled();
    expect(mocks.dispatchPendingVerifiedPurchases).not.toHaveBeenCalled();
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it('keeps the existing authorized execution paths available', async () => {
    for (const handler of handlers.slice(0, 4)) {
      const response = await handler(request('Bearer test-secret'));
      expect(response.status).toBe(200);
    }

    expect(mocks.from).toHaveBeenCalledTimes(3);
    expect(mocks.rpc).toHaveBeenCalledWith('expire_stale_invitations');
    expect(mocks.processNotificationQueueWithDispatcher).toHaveBeenCalledWith({ limit: 50 });
    expect(mocks.dispatchPendingVerifiedPurchases).toHaveBeenCalledWith(25);
  });
});
