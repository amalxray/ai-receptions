import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorizeClinicRequest: vi.fn(),
  permissionDenied: vi.fn(),
  getPublicPageConfig: vi.fn(),
  updateClinicPrintConfig: vi.fn(),
  updatePublicPageConfig: vi.fn(),
  writeAuditLog: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock('@/lib/services/clinicAuthorization', () => ({
  authorizeClinicRequest: mocks.authorizeClinicRequest,
  ADMIN_ROLES: ['owner', 'admin'],
  DATA_ROLES: ['owner', 'admin', 'receptionist'],
}));
vi.mock('@/lib/services/permissionGate', () => ({
  permissionDenied: mocks.permissionDenied,
}));
vi.mock('@/lib/services/clinicPublicConfig', () => ({
  getPublicPageConfig: mocks.getPublicPageConfig,
  updateClinicPrintConfig: mocks.updateClinicPrintConfig,
  updatePublicPageConfig: mocks.updatePublicPageConfig,
}));
vi.mock('@/lib/services/auditService', () => ({
  writeAuditLog: mocks.writeAuditLog,
}));
vi.mock('@/lib/server/logging', () => ({
  logEvent: mocks.logEvent,
}));

import { PATCH } from '@/app/api/clinic/public-page/route';
import { DEFAULT_CLINIC_PRINT_CONFIG } from '@/lib/services/clinicPrintConfig';

const CLINIC_ID = '11111111-1111-1111-1111-111111111111';
const printConfig = {
  ...DEFAULT_CLINIC_PRINT_CONFIG,
  footer_text: 'شكراً لثقتكم',
  tax_number: '12345',
  commercial_register: '67890',
  logo_align: 'center' as const,
  logo_size: 'large' as const,
  labels: {
    name: 'استلمت من',
    service: 'وذلك عن',
    amount: 'القيمة المدفوعة',
  },
};

function patchRequest(printConfigValue: unknown) {
  return new Request(`http://localhost/api/clinic/public-page?clinic_id=${CLINIC_ID}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ print_config: printConfigValue }),
  });
}

describe('PATCH /api/clinic/public-page print settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, user: { id: 'owner-id' } });
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.getPublicPageConfig.mockResolvedValue({ print_config: printConfig });
    mocks.updateClinicPrintConfig.mockResolvedValue({ ok: true });
    mocks.writeAuditLog.mockResolvedValue(undefined);
  });

  it('accepts and saves the full print configuration', async () => {
    const response = await PATCH(patchRequest(printConfig));

    expect(response.status).toBe(200);
    expect(mocks.updateClinicPrintConfig).toHaveBeenCalledWith(CLINIC_ID, printConfig);
  });

  it('continues to accept older print configurations without custom labels', async () => {
    const { labels: _labels, ...legacyConfig } = printConfig;
    const response = await PATCH(patchRequest(legacyConfig));

    expect(response.status).toBe(200);
    expect(mocks.updateClinicPrintConfig).toHaveBeenCalledWith(CLINIC_ID, legacyConfig);
  });
});
