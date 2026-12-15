import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  subscription: { plan_id: 'basic', status: 'active', trial_end: null } as Record<string, unknown> | null,
  overrides: [] as Record<string, unknown>[],
}));

const mockDb = vi.hoisted(() => {
  function chainFor(table: string) {
    const chain: any = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn(() => chain);
    chain.is = vi.fn(() => chain);
    chain.limit = vi.fn(() => chain);
    chain.order = vi.fn(() => chain);
    chain.maybeSingle = vi.fn(() => ({ data: state.subscription, error: null }));
    chain.then = (resolve: any, reject: any) => {
      const data = table === 'clinic_entitlement_overrides' ? state.overrides : [];
      return Promise.resolve({ data, error: null }).then(resolve, reject);
    };
    return chain;
  }
  return { from: vi.fn((table: string) => chainFor(table)) };
});

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: mockDb }));
vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

import { featureGateForClinic } from '@/lib/subscription/featureGateServer';

const clinicId = '11111111-1111-1111-1111-111111111111';

beforeEach(() => {
  vi.clearAllMocks();
  state.subscription = { plan_id: 'basic', status: 'active', trial_end: null };
  state.overrides = [];
});

describe('server feature gate with clinic overrides', () => {
  it('denies payroll to basic and allows it on center', async () => {
    await expect(featureGateForClinic(clinicId, 'payroll')).resolves.toMatchObject({ allowed: false });
    state.subscription = { plan_id: 'center', status: 'active', trial_end: null };
    await expect(featureGateForClinic(clinicId, 'payroll')).resolves.toMatchObject({ allowed: true });
  });

  it('applies an admin grant, then returns to the plan default after removal', async () => {
    state.overrides = [{
      id: 'override-1',
      clinic_id: clinicId,
      entitlement_key: 'payroll',
      override_type: 'enabled',
      value: true,
      reason: 'Temporary grant',
      expires_at: null,
      created_by: 'admin-1',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    }];
    await expect(featureGateForClinic(clinicId, 'payroll')).resolves.toMatchObject({ allowed: true });
    state.overrides = [];
    await expect(featureGateForClinic(clinicId, 'payroll')).resolves.toMatchObject({ allowed: false });
  });

  it('does not apply an expired grant', async () => {
    state.overrides = [{
      id: 'override-1',
      clinic_id: clinicId,
      entitlement_key: 'payroll',
      override_type: 'enabled',
      value: true,
      reason: 'Expired grant',
      expires_at: '2020-01-01T00:00:00.000Z',
      created_by: 'admin-1',
      created_at: '2019-01-01T00:00:00.000Z',
      updated_at: '2019-01-01T00:00:00.000Z',
    }];
    await expect(featureGateForClinic(clinicId, 'payroll')).resolves.toMatchObject({ allowed: false });
  });
});
