import { describe, expect, it } from 'vitest';
import { previousPeriod } from './reportBuilder';

describe('analytics report builder helpers', () => {
  it('builds an equal-length previous period', () => {
    const result = previousPeriod({ from: '2026-12-10T00:00:00.000Z', to: '2026-12-17T00:00:00.000Z' });
    expect(result.from).toBe('2026-12-03T00:00:00.000Z');
    expect(result.to).toBe('2026-12-10T00:00:00.000Z');
  });
});
