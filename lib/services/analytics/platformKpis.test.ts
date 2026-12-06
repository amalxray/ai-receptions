import { describe, expect, it } from 'vitest';
import { buildPlatformKpis, calculateSubscriptionConversionRate } from './platformKpis';

describe('platform KPIs', () => {
  it('calculates the subscription conversion proxy', () => {
    expect(calculateSubscriptionConversionRate(8, 2)).toBe(80);
    expect(calculateSubscriptionConversionRate(0, 0)).toBeNull();
  });

  it('adds previous values and percentage comparisons', () => {
    const result = buildPlatformKpis(
      { activeClinics: 12, newClinics: 4, activeSubscriptions: 8, trialSubscriptions: 2, canceledSubscriptions: 1, conversionRate: 80 },
      { activeClinics: 10, newClinics: 2, activeSubscriptions: 6, trialSubscriptions: 4, canceledSubscriptions: 1, conversionRate: 60 },
    );
    expect(result.activeClinics.previousValue).toBe(10);
    expect(result.activeClinics.changePercent).toBe(20);
    expect(result.subscriptionConversionRate.value).toBe(80);
  });
});
