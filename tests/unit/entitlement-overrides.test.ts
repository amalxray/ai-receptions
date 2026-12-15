import { describe, expect, it } from 'vitest';
import {
  applyFeatureOverride,
  applyLimitOverride,
  isActiveEntitlementOverride,
  type ClinicEntitlementOverride,
} from '@/lib/subscription/entitlementOverrides';

function override(
  overrideType: ClinicEntitlementOverride['override_type'],
  value: unknown,
  expiresAt: string | null = null
): ClinicEntitlementOverride {
  return {
    id: 'override-1',
    clinic_id: 'clinic-1',
    entitlement_key: 'payroll',
    override_type: overrideType,
    value,
    reason: 'temporary admin grant',
    expires_at: expiresAt,
    created_by: 'admin-1',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

describe('clinic entitlement overrides', () => {
  it('grants or denies a feature without changing its plan default', () => {
    expect(applyFeatureOverride(false, override('enabled', true))).toBe(true);
    expect(applyFeatureOverride(true, override('disabled', false))).toBe(false);
  });

  it('ignores expired overrides', () => {
    const expired = override('enabled', true, '2020-01-01T00:00:00.000Z');
    expect(isActiveEntitlementOverride(expired)).toBe(false);
    expect(applyFeatureOverride(false, expired)).toBe(false);
  });

  it('applies numeric and unlimited limit overrides', () => {
    expect(applyLimitOverride(2, override('limit_value', 5))).toBe(5);
    expect(applyLimitOverride(2, override('limit_value', null))).toBeNull();
    expect(applyLimitOverride(2, override('limit_value', 5, '2020-01-01T00:00:00.000Z'))).toBe(2);
  });
});
