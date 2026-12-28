import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorizeClinicRequest: vi.fn(),
  permissionDenied: vi.fn(),
  maybeSingle: vi.fn(),
  filterIn: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  limit: vi.fn().mockReturnThis(),
}));

vi.mock('@/lib/services/clinicAuthorization', () => ({ authorizeClinicRequest: mocks.authorizeClinicRequest }));
vi.mock('@/lib/services/permissionGate', () => ({ permissionDenied: mocks.permissionDenied }));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      in: mocks.filterIn,
      order: mocks.order,
      limit: mocks.limit,
      maybeSingle: mocks.maybeSingle,
    })),
  },
}));
vi.mock('@/lib/clinic/localization', () => ({ loadClinicLocalization: vi.fn() }));
vi.mock('@/lib/services/clinicServiceCatalog', () => ({ listCatalogServices: vi.fn() }));
vi.mock('@/lib/services/auditService', () => ({ writeAuditLog: vi.fn() }));

import { authorizeClinicalPlanAction } from '@/lib/services/patientTreatmentPlans';
import { isSupportedTreatmentPlanActivity } from '@/lib/services/patientTreatmentPlanAccess';
import { ROLE_DEFAULTS } from '@/lib/auth/permissions';

describe('treatment-plan clinical API authorization boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.filterIn.mockReturnThis();
    mocks.order.mockReturnThis();
    mocks.limit.mockReturnThis();
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'doctor', user: { id: 'doctor-user' } });
    mocks.permissionDenied.mockImplementation(async (_request: Request, clinicId: string, required: string) => {
      const auth = await mocks.authorizeClinicRequest(_request, clinicId);
      return auth.authorized && (ROLE_DEFAULTS[auth.role] ?? []).includes(required as never)
        ? null
        : Response.json({ error: 'Forbidden' }, { status: 403 });
    });
    mocks.maybeSingle.mockResolvedValue({ data: { id: 'provider-1', provider_type: 'dentist' }, error: null });
  });

  it('allows an authorized clinic clinician with plan permission', async () => {
    const result = await authorizeClinicalPlanAction(new Request('http://local.test', { headers: { authorization: 'Bearer synthetic' } }), 'clinic-1', 'manage_treatment_plans');
    expect(result.response).toBeNull();
    expect(result.userId).toBe('doctor-user');
    expect(mocks.permissionDenied).toHaveBeenCalledWith(expect.any(Request), 'clinic-1', 'manage_treatment_plans');
  });

  it('limits duplicated owner provider links to one deterministic dental clinician', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'owner', user: { id: 'owner-user' } });
    mocks.maybeSingle.mockResolvedValue({ data: { id: 'provider-duplicate-earliest', provider_type: 'dentist' }, error: null });
    const result = await authorizeClinicalPlanAction(new Request('http://local.test', { headers: { authorization: 'Bearer synthetic' } }), 'clinic-1', 'manage_treatment_plans');
    expect(result.response).toBeNull();
    expect(result.userId).toBe('owner-user');
    expect(mocks.filterIn).toHaveBeenCalledWith('provider_type', ['dentist', 'hygienist']);
    expect(mocks.order).toHaveBeenCalledWith('id', { ascending: true });
    expect(mocks.limit).toHaveBeenCalledWith(1);
  });

  it('rejects an accountant even when their finance role is authenticated', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'accountant', user: { id: 'accountant-user' } });
    const result = await authorizeClinicalPlanAction(new Request('http://local.test', { headers: { authorization: 'Bearer synthetic' } }), 'clinic-1', 'approve_treatment_plans');
    expect(result.response?.status).toBe(403);
    expect(result.userId).toBeNull();
    expect(mocks.maybeSingle).not.toHaveBeenCalled();
  });

  it('rejects a user who has a delegated key but is not a dental clinician', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'manager', user: { id: 'manager-user' } });
    mocks.permissionDenied.mockResolvedValue(null); // an explicit clinic permission override is the delegated grant under test
    mocks.maybeSingle.mockResolvedValue({ data: { id: 'provider-2', provider_type: 'staff' }, error: null });
    const result = await authorizeClinicalPlanAction(new Request('http://local.test', { headers: { authorization: 'Bearer synthetic' } }), 'clinic-1', 'approve_treatment_plans');
    expect(result.response?.status).toBe(403);
    expect(result.userId).toBeNull();
  });

  it('rejects a clinic request without a verified membership', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: false, status: 403 });
    const result = await authorizeClinicalPlanAction(new Request('http://local.test'), 'other-clinic', 'manage_treatment_plans');
    expect(result.response?.status).toBe(403);
    expect(mocks.permissionDenied).not.toHaveBeenCalled();
  });

  it('restricts treatment plans to the dental-clinic activity type', () => {
    expect(isSupportedTreatmentPlanActivity('clinic')).toBe(true);
    expect(isSupportedTreatmentPlanActivity('dental_lab')).toBe(false);
    expect(isSupportedTreatmentPlanActivity('imaging_center')).toBe(false);
    expect(isSupportedTreatmentPlanActivity(null)).toBe(false);
  });
});
