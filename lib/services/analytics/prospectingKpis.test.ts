import { describe, expect, it } from 'vitest';
import { buildProspectingKpis, calculateReplyRate } from './prospectingKpis';

describe('prospecting KPIs', () => {
  it('calculates reply rate safely', () => {
    expect(calculateReplyRate(20, 5)).toBe(25);
    expect(calculateReplyRate(0, 0)).toBeNull();
  });

  it('exposes email funnel metrics', () => {
    const result = buildProspectingKpis(
      { sent: 10, delivered: 8, opened: 5, clicked: 2, bounced: 2, replyRate: 30 },
      { sent: 5, delivered: 4, opened: 2, clicked: 1, bounced: 1, replyRate: 20 },
    );
    expect(result.delivered.value).toBe(8);
    expect(result.replyRate.previousValue).toBe(20);
  });
});
