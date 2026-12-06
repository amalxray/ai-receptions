import { describe, expect, it } from 'vitest';
import { buildUsageKpis, calculateUsageRaw } from './usageKpis';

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
});
