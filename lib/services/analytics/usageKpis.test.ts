import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock('@/lib/server/logging', () => ({ logEvent: mocks.logEvent }));

import { buildUsageKpis, calculateUsageRaw, getUsageKpis } from './usageKpis';

function makeQuery(result: { data: unknown; count?: number | null; error: { message: string } | null }) {
  const query: Record<string, any> = {};
  for (const method of ['select', 'gte', 'lte']) {
    query[method] = vi.fn(() => query);
  }
  query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return query;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('usage KPIs', () => {
  it('calculates appointment outcomes and completion rate', () => {
    const raw = calculateUsageRaw(
      3,
      [{ status: 'completed' }, { status: 'cancelled' }, { status: 'no_show' }, { status: 'completed' }],
      7,
      1234,
    );
    expect(raw.completionRate).toBe(50);
    expect(raw.cancellations).toBe(1);
    expect(raw.noShows).toBe(1);
  });

  it('builds comparable usage KPIs', () => {
    const result = buildUsageKpis(
      calculateUsageRaw(3, [{ status: 'completed' }], 7, 100),
      calculateUsageRaw(2, [{ status: 'completed' }, { status: 'cancelled' }], 4, 50),
    );
    expect(result.aiTokens.value).toBe(100);
    expect(result.conversations.changePercent).toBe(75);
  });

  it('keeps other usage KPIs when one source query fails and reports that source', async () => {
    mocks.from.mockImplementation((table: string) => {
      const results: Record<string, { data: unknown; count?: number | null; error: { message: string } | null }> = {
        patients: { data: null, count: 4, error: null },
        appointments: { data: [{ status: 'completed' }, { status: 'no_show' }], error: null },
        conversations: { data: null, count: 7, error: null },
        ai_usage: { data: null, error: { message: 'column total_tokens is unavailable' } },
      };
      return makeQuery(results[table]);
    });

    const result = await getUsageKpis(
      { from: '2026-12-01T00:00:00.000Z', to: '2026-12-07T00:00:00.000Z' },
      { from: '2026-11-24T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' },
    );

    expect(result.patients.value).toBe(4);
    expect(result.appointments.value).toBe(2);
    expect(result.aiTokens.value).toBeNull();
    expect(result.errors).toEqual(['ai usage']);
    expect(mocks.logEvent).toHaveBeenCalledWith(
      'admin_analytics_usage_query_failed',
      expect.objectContaining({ source: 'ai usage' }),
      'error',
    );
  });
});
