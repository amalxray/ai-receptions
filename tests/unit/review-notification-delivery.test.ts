import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  results: [] as Array<{ data: any; error: any }>,
  claimResults: [] as Array<{ data: any; error: any }>,
  calls: [] as Array<{ table: string; method: string; args: unknown[] }>,
  rpcCalls: [] as Array<{ name: string; args: unknown }>,
  from: vi.fn(),
  rpc: vi.fn(),
  createInAppNotification: vi.fn(),
  logEvent: vi.fn(),
}));

function makeQuery(table: string, result: { data: any; error: any }) {
  const query: any = {};
  for (const method of ['select', 'update', 'eq', 'is', 'lte', 'order', 'limit']) {
    query[method] = vi.fn((...args: unknown[]) => {
      state.calls.push({ table, method, args });
      return query;
    });
  }
  query.maybeSingle = vi.fn(async () => result);
  query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return query;
}

state.from.mockImplementation((table: string) => {
  state.calls.push({ table, method: 'from', args: [] });
  return makeQuery(table, state.results.shift() ?? { data: null, error: null });
});
state.rpc.mockImplementation((name: string, args: unknown) => {
  state.rpcCalls.push({ name, args });
  return Promise.resolve(state.claimResults.shift() ?? { data: [], error: null });
});

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: state.from, rpc: state.rpc } }));
vi.mock('@/lib/notifications/inAppNotifier', () => ({
  createInAppNotification: state.createInAppNotification,
}));
vi.mock('@/lib/server/logging', () => ({ logEvent: state.logEvent }));

import {
  enqueueAndDeliverReviewNotification,
  retryPendingReviewNotifications,
} from '@/lib/services/reviewNotificationDelivery';

const record = {
  clinicId: 'clinic-synthetic-1',
  clinicSlug: 'sample-dental-clinic',
  reviewId: 'review-synthetic-1',
  rating: 5,
  authorName: 'Synthetic Reviewer',
  comment: 'Synthetic review',
};

function claim(token: string) {
  return { review_id: record.reviewId, lease_token: token };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.results = [];
  state.claimResults = [];
  state.calls = [];
  state.rpcCalls = [];
  state.createInAppNotification.mockResolvedValue({ id: 'notification-synthetic-1' });
});

describe('review notification outbox claims', () => {
  it('claims and completes one tenant-linked notification using the lease token', async () => {
    state.claimResults = [{ data: [claim('lease-1')], error: null }];
    state.results = [{ data: { review_id: record.reviewId }, error: null }];

    await expect(enqueueAndDeliverReviewNotification(record)).resolves.toBe(true);
    expect(state.rpcCalls).toEqual([{
      name: 'claim_review_notification_outbox',
      args: { p_review_id: record.reviewId, p_limit: 1 },
    }]);
    expect(state.createInAppNotification).toHaveBeenCalledWith(expect.objectContaining({
      clinicId: record.clinicId,
      sourceReviewId: record.reviewId,
      link: `/dashboard/${record.clinicSlug}/reviews`,
    }));
    expect(state.calls.filter(({ method, args }) => method === 'eq' && args[0] === 'lease_token')).toContainEqual({
      table: 'review_notification_outbox', method: 'eq', args: ['lease_token', 'lease-1'],
    });
  });

  it('two workers cannot both deliver the same claimed task', async () => {
    state.claimResults = [
      { data: [claim('worker-one-token')], error: null },
      { data: [], error: null },
    ];
    state.results = [
      { data: { id: record.reviewId, clinic_id: record.clinicId, rating: 5, author_name: record.authorName, comment: record.comment }, error: null },
      { data: { slug: record.clinicSlug }, error: null },
      { data: { review_id: record.reviewId }, error: null },
    ];

    const results = await Promise.all([
      retryPendingReviewNotifications(),
      retryPendingReviewNotifications(),
    ]);

    expect(results).toEqual([
      { found: 1, delivered: 1, failed: 0 },
      { found: 0, delivered: 0, failed: 0 },
    ]);
    expect(state.createInAppNotification).toHaveBeenCalledOnce();
    expect(state.rpcCalls).toHaveLength(2);
  });

  it('allows immediate and scheduled workers to overlap without duplicate delivery', async () => {
    state.claimResults = [
      { data: [claim('immediate-worker-token')], error: null },
      { data: [], error: null },
    ];
    state.results = [{ data: { review_id: record.reviewId }, error: null }];

    const [immediate, scheduled] = await Promise.all([
      enqueueAndDeliverReviewNotification(record),
      retryPendingReviewNotifications(),
    ]);

    expect(immediate).toBe(true);
    expect(scheduled).toEqual({ found: 0, delivered: 0, failed: 0 });
    expect(state.createInAppNotification).toHaveBeenCalledOnce();
    expect(state.rpcCalls).toHaveLength(2);
  });

  it('recovers an expired lease with a new token', async () => {
    state.claimResults = [{ data: [claim('recovered-token')], error: null }];
    state.results = [
      { data: { id: record.reviewId, clinic_id: record.clinicId, rating: 5, author_name: record.authorName, comment: record.comment }, error: null },
      { data: { slug: record.clinicSlug }, error: null },
      { data: { review_id: record.reviewId }, error: null },
    ];

    await expect(retryPendingReviewNotifications()).resolves.toEqual({ found: 1, delivered: 1, failed: 0 });
    expect(state.calls).toContainEqual({
      table: 'review_notification_outbox', method: 'eq', args: ['lease_token', 'recovered-token'],
    });
  });

  it('does not acknowledge a task after its lease token has been replaced', async () => {
    state.claimResults = [{ data: [claim('stale-worker-token')], error: null }];
    state.results = [
      { data: null, error: null },
      { data: null, error: null },
    ];

    await expect(enqueueAndDeliverReviewNotification(record)).resolves.toBe(false);
    expect(state.calls).toContainEqual({
      table: 'review_notification_outbox', method: 'eq', args: ['lease_token', 'stale-worker-token'],
    });
    expect(state.logEvent).toHaveBeenCalledWith('review_notification_retry_state_failed', expect.any(Object), 'error');
  });

  it('keeps a failed immediate send pending for the scheduled worker without duplicating the alert', async () => {
    state.claimResults = [
      { data: [claim('lease-before-failure')], error: null },
      { data: [claim('lease-after-retry-time')], error: null },
    ];
    state.createInAppNotification
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'notification-synthetic-1' });
    state.results = [
      { data: { attempts: 0 }, error: null },
      { data: { review_id: record.reviewId }, error: null },
      { data: { id: record.reviewId, clinic_id: record.clinicId, rating: 5, author_name: record.authorName, comment: record.comment }, error: null },
      { data: { slug: record.clinicSlug }, error: null },
      { data: { review_id: record.reviewId }, error: null },
    ];

    await expect(enqueueAndDeliverReviewNotification(record)).resolves.toBe(false);
    const retryUpdate = state.calls.find(({ method }) => method === 'update');
    expect(retryUpdate?.args[0]).toMatchObject({
      attempts: 1,
      last_error: 'Review notification insert returned no row',
      lease_token: null,
      lease_expires_at: null,
    });

    await expect(retryPendingReviewNotifications()).resolves.toEqual({ found: 1, delivered: 1, failed: 0 });
    expect(state.createInAppNotification).toHaveBeenCalledTimes(2);
    expect(state.rpcCalls[1]).toEqual({
      name: 'claim_review_notification_outbox',
      args: { p_review_id: null, p_limit: 25 },
    });
    expect(state.calls.filter(({ method, args }) => method === 'eq' && args[0] === 'lease_token')).toContainEqual({
      table: 'review_notification_outbox', method: 'eq', args: ['lease_token', 'lease-after-retry-time'],
    });
  });
});
