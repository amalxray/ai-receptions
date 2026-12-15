import { describe, expect, it, vi } from 'vitest';

const mockLogging = vi.hoisted(() => ({ logEvent: vi.fn(), sanitizeLogPayload: vi.fn((value) => value) }));
vi.mock('@/lib/server/logging', () => mockLogging);

const mockDb = vi.hoisted(() => ({
  from: vi.fn(() => ({
    insert: vi.fn(async () => ({ error: { message: 'audit insert failed' } })),
  })),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: mockDb }));

import { writeAuditLog } from '@/lib/services/auditService';

describe('writeAuditLog', () => {
  it('checks Supabase insert errors and logs the failed audit write', async () => {
    await expect(writeAuditLog({
      clinicId: 'clinic-1',
      actorUserId: 'admin-1',
      action: 'subscription_entitlement.override_set',
    })).resolves.toBeUndefined();

    expect(mockLogging.logEvent).toHaveBeenCalledWith(
      'audit_write_error',
      expect.objectContaining({ action: 'subscription_entitlement.override_set' }),
      'error'
    );
  });
});
