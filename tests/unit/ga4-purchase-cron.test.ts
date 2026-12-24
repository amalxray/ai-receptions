import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  dispatch: vi.fn(async () => ({
    claimed: 2,
    sent: 1,
    retryScheduled: 1,
    blocked: 0,
    failed: 0,
    unconfigured: false,
  })),
}));

vi.mock('@/lib/analytics/ga4MeasurementProtocol', () => ({
  dispatchPendingVerifiedPurchases: state.dispatch,
}));
vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

import { GET } from '@/app/api/cron/ga4-purchase-outbox/route';

describe('GA4 purchase outbox cron endpoint', () => {
  let originalSecret: string | undefined;

  beforeEach(() => {
    originalSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'cron-test-secret';
    state.dispatch.mockClear();
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it('fails closed when the cron secret is not configured', async () => {
    delete process.env.CRON_SECRET;

    const response = await GET(new Request('https://example.test/api/cron/ga4-purchase-outbox'));

    expect(response.status).toBe(503);
    expect(state.dispatch).not.toHaveBeenCalled();
  });

  it('rejects requests without the Vercel cron bearer token', async () => {
    const response = await GET(new Request('https://example.test/api/cron/ga4-purchase-outbox'));

    expect(response.status).toBe(401);
    expect(state.dispatch).not.toHaveBeenCalled();
  });

  it('runs the pending outbox batch with the configured bearer token', async () => {
    const response = await GET(new Request('https://example.test/api/cron/ga4-purchase-outbox', {
      headers: { authorization: 'Bearer cron-test-secret' },
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: { claimed: 2, sent: 1, retryScheduled: 1, blocked: 0, failed: 0, unconfigured: false },
    });
    expect(state.dispatch).toHaveBeenCalledWith(25);
  });
});
