import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockAdmin = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
}));
vi.mock('@/lib/services/platformAdmin', () => mockAdmin);
vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

const mockDb = vi.hoisted(() => {
  const clinicQuery: any = {};
  clinicQuery.select = vi.fn(() => clinicQuery);
  clinicQuery.eq = vi.fn(() => clinicQuery);
  clinicQuery.maybeSingle = vi.fn(() => ({
    data: { id: '11111111-1111-1111-1111-111111111111' },
    error: null,
  }));
  return {
    from: vi.fn(() => clinicQuery),
    rpc: vi.fn(async () => ({ data: { id: 'override-1' }, error: null })),
  };
});
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: mockDb }));

import { POST } from '@/app/api/admin/subscriptions/[clinicId]/entitlements/route';
import { DELETE } from '@/app/api/admin/subscriptions/[clinicId]/entitlements/[key]/route';

const clinicId = '11111111-1111-1111-1111-111111111111';
const actorId = '22222222-2222-2222-2222-222222222222';
const context = { params: Promise.resolve({ clinicId }) };

beforeEach(() => {
  vi.clearAllMocks();
  mockAdmin.requirePlatformAdmin.mockResolvedValue({
    ok: true,
    admin: { id: 'admin-row', user_id: actorId, email: 'admin@example.com', role: 'owner' },
  });
  mockDb.rpc.mockResolvedValue({ data: { id: 'override-1' }, error: null });
});

describe('admin clinic entitlement override APIs', () => {
  it('records a feature grant through the atomic admin RPC', async () => {
    const request = new Request('http://localhost/api/admin/subscriptions/clinic/entitlements', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        entitlement_key: 'payroll',
        override_type: 'enabled',
        reason: 'Temporary support grant',
      }),
    });

    const response = await POST(request, context);
    expect(response.status).toBe(200);
    expect(mockDb.rpc).toHaveBeenCalledWith('admin_set_clinic_entitlement_override', {
      p_actor_user_id: actorId,
      p_clinic_id: clinicId,
      p_entitlement_key: 'payroll',
      p_override_type: 'enabled',
      p_value: true,
      p_reason: 'Temporary support grant',
      p_expires_at: null,
    });
  });

  it('rejects unknown entitlement keys before persistence', async () => {
    const request = new Request('http://localhost/api/admin/subscriptions/clinic/entitlements', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        entitlement_key: 'unknown',
        override_type: 'enabled',
        reason: 'Invalid key',
      }),
    });

    expect((await POST(request, context)).status).toBe(400);
    expect(mockDb.rpc).not.toHaveBeenCalled();
  });

  it('removes an override through the audited admin RPC', async () => {
    const request = new Request('http://localhost/api/admin/subscriptions/clinic/entitlements/payroll', {
      method: 'DELETE',
    });

    const response = await DELETE(request, { params: Promise.resolve({ clinicId, key: 'payroll' }) });
    expect(response.status).toBe(200);
    expect(mockDb.rpc).toHaveBeenCalledWith('admin_delete_clinic_entitlement_override', {
      p_actor_user_id: actorId,
      p_clinic_id: clinicId,
      p_entitlement_key: 'payroll',
    });
  });
});
