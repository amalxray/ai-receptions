import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  results: [] as Array<{ data: any; error: any }>,
  calls: [] as Array<{ method: string; args: unknown[] }>,
  from: vi.fn(),
  logEvent: vi.fn(),
}));

function makeQuery(result: { data: any; error: any }) {
  const query: any = {};
  for (const method of ['insert', 'select', 'eq']) {
    query[method] = vi.fn((...args: unknown[]) => {
      state.calls.push({ method, args });
      return query;
    });
  }
  query.single = vi.fn(async () => result);
  query.maybeSingle = vi.fn(async () => result);
  return query;
}

state.from.mockImplementation(() => makeQuery(state.results.shift() ?? { data: null, error: null }));

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: state.from } }));
vi.mock('@/lib/server/logging', () => ({ logEvent: state.logEvent }));

import { createInAppNotification } from '@/lib/notifications/inAppNotifier';

beforeEach(() => {
  vi.clearAllMocks();
  state.calls = [];
  state.results = [];
});

describe('review notification idempotency', () => {
  it('returns the existing tenant-scoped notification after a unique-key conflict', async () => {
    const existing = { id: 'notification-synthetic-1', clinic_id: 'clinic-synthetic-1' };
    state.results = [
      { data: null, error: { code: '23505', message: 'unique source review notification' } },
      { data: existing, error: null },
    ];

    await expect(createInAppNotification({
      clinicId: 'clinic-synthetic-1',
      sourceReviewId: 'review-synthetic-1',
      event: 'system',
      title: 'Synthetic review',
      body: 'Synthetic rating',
      link: '/dashboard/sample-dental-clinic/reviews',
    })).resolves.toEqual(existing);

    expect(state.calls.filter(({ method }) => method === 'eq').map(({ args }) => args)).toEqual([
      ['clinic_id', 'clinic-synthetic-1'],
      ['source_review_id', 'review-synthetic-1'],
      ['channel', 'inapp'],
    ]);
  });
});