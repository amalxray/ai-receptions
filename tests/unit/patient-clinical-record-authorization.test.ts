import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorizeClinicRequest: vi.fn(),
  permissionDenied: vi.fn(),
  maybeSingle: vi.fn(),
  rows: vi.fn(),
  rpc: vi.fn(),
  activeTable: '',
  filters: [] as Array<[string, ...unknown[]]>,
}));

vi.mock('@/lib/services/clinicAuthorization', () => ({ authorizeClinicRequest: mocks.authorizeClinicRequest }));
vi.mock('@/lib/services/permissionGate', () => ({ permissionDenied: mocks.permissionDenied }));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn((table: string) => {
      mocks.activeTable = table;
      const query: Record<string, unknown> = {};
      query.select = (...args: unknown[]) => { mocks.filters.push(['select', ...args]); return query; };
      query.eq = (...args: unknown[]) => { mocks.filters.push(['eq', ...args]); return query; };
      query.is = (...args: unknown[]) => { mocks.filters.push(['is', ...args]); return query; };
      query.order = (...args: unknown[]) => { mocks.filters.push(['order', ...args]); return query; };
      query.then = (resolve: (value: unknown) => unknown) => resolve(mocks.rows());
      query.maybeSingle = mocks.maybeSingle;
      return query;
    }),
    rpc: mocks.rpc,
  },
}));
vi.mock('@/lib/services/auditService', () => ({ writeAuditLog: vi.fn() }));

import { authorizePrescriptionAction, authorizeTreatmentSessionAction, savePrescriptionDraft } from '@/lib/services/patientClinicalRecords';

const request = () => new Request('http://local.test', { headers: { authorization: 'Bearer synthetic-test-token' } });

describe('clinical-record API authorization boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.activeTable = '';
    mocks.filters = [];
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'doctor', user: { id: 'doctor-a' } });
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.maybeSingle.mockResolvedValue({ data: { id: 'provider-a', provider_type: 'dentist' }, error: null });
    mocks.rows.mockResolvedValue({ data: [{ id: 'provider-a', provider_type: 'dentist' }], error: null });
    mocks.rpc.mockReset();
  });

  it.each([
    ['manage_clinical_sessions', () => authorizeTreatmentSessionAction(request(), 'clinic-a', 'manage_clinical_sessions')],
    ['approve_clinical_sessions', () => authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions')],
    ['correct_clinical_sessions', () => authorizeTreatmentSessionAction(request(), 'clinic-a', 'correct_clinical_sessions')],
    ['manage_prescriptions', () => authorizePrescriptionAction(request(), 'clinic-a', 'manage_prescriptions')],
    ['issue_prescriptions', () => authorizePrescriptionAction(request(), 'clinic-a', 'issue_prescriptions')],
    ['discontinue_prescriptions', () => authorizePrescriptionAction(request(), 'clinic-a', 'discontinue_prescriptions')],
  ])('denies an accountant from %s even with a stale clinician row and explicit grant', async (_permission, authorize) => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'accountant', user: { id: 'accountant-a' } });
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.maybeSingle.mockResolvedValue({ data: { id: 'stale-dentist-row', provider_type: 'dentist' }, error: null });

    const result = await authorize();

    expect(result.response?.status).toBe(403);
    expect(result.userId).toBeNull();
    expect(mocks.permissionDenied).not.toHaveBeenCalled();
    expect(mocks.maybeSingle).not.toHaveBeenCalled();
  });

  it('allows a clinic dentist only after membership, permission, and provider verification', async () => {
    const result = await authorizePrescriptionAction(request(), 'clinic-a', 'issue_prescriptions');

    expect(result).toEqual({ response: null, userId: 'doctor-a', providerId: 'provider-a', providerType: 'dentist' });
    expect(mocks.authorizeClinicRequest).toHaveBeenCalledWith(expect.any(Request), 'clinic-a');
    expect(mocks.permissionDenied).toHaveBeenCalledWith(expect.any(Request), 'clinic-a', 'issue_prescriptions');
  });

  it('denies a clinic member without a matching active clinician provider row', async () => {
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.rows.mockResolvedValue({ data: [], error: null });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions');

    expect(result.response?.status).toBe(403);
    expect(result.userId).toBeNull();
  });

  it('returns a provider-link ambiguity instead of choosing a provider arbitrarily', async () => {
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({
      data: [
        { id: 'provider-a', provider_type: 'dentist' },
        { id: 'provider-b', provider_type: 'dentist' },
      ],
      error: null,
    });
    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions');
    expect(result.response?.status).toBe(409);
    expect(result.response && (await result.response.clone().json()).code).toBe('PROVIDER_LINK_AMBIGUOUS');
  });

  it('denies a user without membership before evaluating clinical permissions', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: false, status: 403 });

    const result = await authorizePrescriptionAction(request(), 'clinic-b', 'issue_prescriptions');

    expect(result.response?.status).toBe(403);
    expect(mocks.permissionDenied).not.toHaveBeenCalled();
    expect(mocks.maybeSingle).not.toHaveBeenCalled();
  });

  it('rejects a prescription draft linked to a session outside the supplied clinic and patient', async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(savePrescriptionDraft({
      mode: 'create', clinicId: 'clinic-a', patientId: 'patient-a', actorUserId: 'doctor-a',
      input: {
        session_id: 'session-b',
        items: [{ medication_name: 'دواء اصطناعي', dose: 'قرص', route: 'عن طريق الفم', frequency: 'مرة يومياً', duration: '3 أيام' }],
      },
    })).rejects.toThrow('PRESCRIPTION_SESSION_NOT_FOUND');
    expect(mocks.filters).toContainEqual(['eq', 'clinic_id', 'clinic-a']);
    expect(mocks.filters).toContainEqual(['eq', 'patient_id', 'patient-a']);
    expect(mocks.filters).toContainEqual(['eq', 'id', 'session-b']);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('accepts a prescription draft linked to a session in the same clinic and patient', async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id: 'session-a', clinic_id: 'clinic-a', patient_id: 'patient-a', status: 'draft' }, error: null });
    mocks.rpc.mockResolvedValue({ data: [{ prescription_id: 'prescription-a', version_id: 'version-a', version_number: 1 }], error: null });
    const result = await savePrescriptionDraft({
      mode: 'create', clinicId: 'clinic-a', patientId: 'patient-a', actorUserId: 'doctor-a',
      input: {
        session_id: 'session-a',
        items: [{ medication_name: 'دواء اصطناعي', dose: 'قرص', route: 'عن طريق الفم', frequency: 'مرة يومياً', duration: '3 أيام' }],
      },
    });
    expect(result).toEqual({ prescriptionId: 'prescription-a', versionId: 'version-a', versionNumber: 1 });
    expect(mocks.filters).toContainEqual(['eq', 'clinic_id', 'clinic-a']);
    expect(mocks.filters).toContainEqual(['eq', 'patient_id', 'patient-a']);
    expect(mocks.filters).toContainEqual(['eq', 'id', 'session-a']);
    expect(mocks.rpc).toHaveBeenCalledOnce();
  });
});
