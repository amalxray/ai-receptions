import { describe, expect, it } from 'vitest';
import { canUseFeature, evaluateFeatureGate } from '@/lib/subscription/featureGate';

describe('subscription feature allowlist', () => {
  it('keeps core features available on the basic plan', () => {
    for (const feature of ['invoices', 'reports', 'whatsapp', 'team']) {
      expect(canUseFeature('basic', feature)).toBe(true);
    }
  });

  it.each([
    'payroll',
    'financial_intelligence',
    'multi_clinic',
    'unlimited_doctors',
    'marketing_agent',
    'priority_support',
  ])('restricts %s to center by default', (feature) => {
    expect(canUseFeature('advanced', feature)).toBe(false);
    expect(canUseFeature('center', feature)).toBe(true);
  });

  it('fails closed for unknown feature keys', () => {
    expect(canUseFeature('center', 'unregistered_feature')).toBe(false);
    expect(evaluateFeatureGate('center', 'unregistered_feature')).toMatchObject({
      allowed: false,
      reason: 'unknown_feature',
    });
  });
});
