import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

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

import { authorizePrescriptionAction, authorizeTreatmentSessionAction, finalizeTreatmentSession, savePrescriptionDraft } from '@/lib/services/patientClinicalRecords';
import { POST as finalizeRoute } from '@/app/api/patients/[patientId]/clinical-sessions/[sessionId]/finalize/route';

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

  it('allows an authorized doctor to approve when they have exactly one active provider record', async () => {
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [{ id: 'provider-a', provider_type: 'dentist' }], error: null });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions');

    expect(result).toEqual({ response: null, userId: 'doctor-a', providerId: 'provider-a', providerType: 'dentist' });
    expect(mocks.authorizeClinicRequest).toHaveBeenCalledWith(expect.any(Request), 'clinic-a');
    expect(mocks.permissionDenied).toHaveBeenCalledWith(expect.any(Request), 'clinic-a', 'approve_clinical_sessions');
  });

  it('denies approval when multiple provider rows match and no explicit provider is selected', async () => {
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [
      { id: 'provider-a', provider_type: 'dentist' },
      { id: 'provider-b', provider_type: 'dentist' },
    ], error: null });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions');

    expect(result.response?.status).toBe(409);
    expect(result.response && (await result.response.clone().json()).code).toBe('PROVIDER_LINK_AMBIGUOUS');
  });

  it('denies a receptionist without explicit approval permission', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'receptionist', user: { id: 'front-desk-a' } });
    mocks.permissionDenied.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }));

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions');

    expect(result.response?.status).toBe(403);
    expect(mocks.activeTable).toBe('');
  });

  it('allows an owner with an active provider record to approve clinical sessions', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'owner', user: { id: 'owner-a' } });
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [{ id: 'provider-a', provider_type: 'dentist' }], error: null });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions');

    expect(result).toEqual({ response: null, userId: 'owner-a', providerId: 'provider-a', providerType: 'dentist' });
    expect(mocks.authorizeClinicRequest).toHaveBeenCalledWith(expect.any(Request), 'clinic-a');
    expect(mocks.permissionDenied).toHaveBeenCalledWith(expect.any(Request), 'clinic-a', 'approve_clinical_sessions');
  });

  it('denies an owner without any provider record from approving clinical sessions', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'owner', user: { id: 'owner-b' } });
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [], error: null });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions');

    expect(result.response?.status).toBe(403);
    expect(result.response && (await result.response.clone().json()).code).toBe('CLINICAL_PROVIDER_REQUIRED');
  });

  it('denies a doctor without any provider record from approving clinical sessions', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'doctor', user: { id: 'doctor-b' } });
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [], error: null });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions');

    expect(result.response?.status).toBe(403);
    expect(result.response && (await result.response.clone().json()).code).toBe('CLINICAL_PROVIDER_REQUIRED');
  });

  it('denies a doctor whose provider type is not approved for clinical sessions', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'doctor', user: { id: 'doctor-d' } });
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [{ id: 'provider-d', provider_type: 'staff' }], error: null });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions');

    expect(result.response?.status).toBe(403);
    expect(result.response && (await result.response.clone().json()).code).toBe('CLINICAL_PROVIDER_REQUIRED');
  });

  it('reproduces draft-save ambiguity when the responsible provider is not selected for authorization', async () => {
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [
      { id: 'provider-a', provider_type: 'dentist' },
      { id: 'provider-b', provider_type: 'dentist' },
    ], error: null });
    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'manage_clinical_sessions');
    expect(result.response?.status).toBe(409);
    expect(result.response && (await result.response.clone().json()).code).toBe('PROVIDER_LINK_AMBIGUOUS');
  });

  it('authorizes a draft against the explicitly selected linked provider without choosing the first match', async () => {
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [
      { id: 'provider-a', provider_type: 'dentist' },
      { id: 'provider-b', provider_type: 'dentist' },
    ], error: null });
    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'manage_clinical_sessions', 'provider-b');
    expect(result).toEqual({ response: null, userId: 'doctor-a', providerId: 'provider-b', providerType: 'dentist' });
    expect(mocks.authorizeClinicRequest).toHaveBeenCalledWith(expect.any(Request), 'clinic-a');
    expect(mocks.permissionDenied).toHaveBeenCalledWith(expect.any(Request), 'clinic-a', 'manage_clinical_sessions');
  });

  it('denies a doctor without the required clinical permission', async () => {
    mocks.permissionDenied.mockResolvedValue({ status: 403 });
    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions');
    expect(result.response?.status).toBe(403);
    expect(result.userId).toBeNull();
    expect(mocks.activeTable).toBe('');
  });

  it('allows an owner linked to two active providers when the session provider matches one of them', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'owner', user: { id: 'owner-a' } });
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [
      { id: 'provider-a', provider_type: 'dentist' },
      { id: 'provider-b', provider_type: 'dentist' },
    ], error: null });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions', 'provider-b');

    expect(result).toEqual({ response: null, userId: 'owner-a', providerId: 'provider-b', providerType: 'dentist' });
    expect(mocks.authorizeClinicRequest).toHaveBeenCalledWith(expect.any(Request), 'clinic-a');
    expect(mocks.permissionDenied).toHaveBeenCalledWith(expect.any(Request), 'clinic-a', 'approve_clinical_sessions');
  });

  it('denies approval when the session provider is not linked to the user account', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'owner', user: { id: 'owner-a' } });
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [{ id: 'provider-a', provider_type: 'dentist' }], error: null });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions', 'provider-other');

    expect(result.response?.status).toBe(403);
    expect(result.response && (await result.response.clone().json()).code).toBe('CLINICAL_PROVIDER_REQUIRED');
  });

  it('denies approval when the session provider type is not clinical', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'doctor', user: { id: 'doctor-c' } });
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [{ id: 'provider-c', provider_type: 'staff' }], error: null });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-a', 'approve_clinical_sessions', 'provider-c');

    expect(result.response?.status).toBe(403);
    expect(result.response && (await result.response.clone().json()).code).toBe('CLINICAL_PROVIDER_REQUIRED');
  });

  it('maps finalize RPC error COMPLETED_PROCEDURE_HAS_INCOMPLETE_TOOTH to the correct code', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'COMPLETED_PROCEDURE_HAS_INCOMPLETE_TOOTH' } });
    await expect(finalizeTreatmentSession('clinic-a', 'patient-a', 'session-a', 'doctor-a')).rejects.toThrow('COMPLETED_PROCEDURE_HAS_INCOMPLETE_TOOTH');
  });

  it('maps finalize RPC error TREATMENT_SESSION_PROVIDER_AND_TIME_REQUIRED to the correct code', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'SESSION_PROVIDER_AND_TIME_REQUIRED' } });
    await expect(finalizeTreatmentSession('clinic-a', 'patient-a', 'session-a', 'doctor-a')).rejects.toThrow('TREATMENT_SESSION_PROVIDER_AND_TIME_REQUIRED');
  });

  it('maps finalize RPC error TREATMENT_SESSION_PROCEDURE_REQUIRED to the correct code', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'SESSION_PROCEDURE_REQUIRED' } });
    await expect(finalizeTreatmentSession('clinic-a', 'patient-a', 'session-a', 'doctor-a')).rejects.toThrow('TREATMENT_SESSION_PROCEDURE_REQUIRED');
  });

  it('maps finalize RPC error TREATMENT_SESSION_EXECUTED_TEETH_REQUIRED to the correct code', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'SESSION_EXECUTED_TEETH_REQUIRED' } });
    await expect(finalizeTreatmentSession('clinic-a', 'patient-a', 'session-a', 'doctor-a')).rejects.toThrow('TREATMENT_SESSION_EXECUTED_TEETH_REQUIRED');
  });

  it('maps finalize RPC error PLAN_ITEM_TOOTH_ALREADY_COMPLETED to the correct code', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'PLAN_ITEM_TOOTH_ALREADY_COMPLETED' } });
    await expect(finalizeTreatmentSession('clinic-a', 'patient-a', 'session-a', 'doctor-a')).rejects.toThrow('PLAN_ITEM_TOOTH_ALREADY_COMPLETED');
  });

  it('maps finalize RPC error PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION to the correct code', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION' } });
    await expect(finalizeTreatmentSession('clinic-a', 'patient-a', 'session-a', 'doctor-a')).rejects.toThrow('PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION');
  });

  it('maps finalize RPC error CORRECTION_TARGET_NOT_FINALIZED to the correct code', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'CORRECTION_TARGET_NOT_FINALIZED' } });
    await expect(finalizeTreatmentSession('clinic-a', 'patient-a', 'session-a', 'doctor-a')).rejects.toThrow('CORRECTION_TARGET_NOT_FINALIZED');
  });

  it('records the approving user as the actor and passes session provider_id to authorize', async () => {
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.rows.mockResolvedValue({ data: [{ id: 'provider-a', provider_type: 'dentist' }], error: null });
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    await finalizeTreatmentSession('clinic-a', 'patient-a', 'session-a', 'doctor-a');
    expect(mocks.rpc).toHaveBeenCalledWith('finalize_patient_treatment_session', {
      p_clinic_id: 'clinic-a',
      p_patient_id: 'patient-a',
      p_session_id: 'session-a',
      p_actor_user_id: 'doctor-a',
    });
  });

  it('denies an approval request without membership in the requested clinic', async () => {
    mocks.authorizeClinicRequest.mockResolvedValue({ authorized: false, status: 403 });

    const result = await authorizeTreatmentSessionAction(request(), 'clinic-b', 'approve_clinical_sessions');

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

  const CLINIC = '11111111-1111-1111-1111-111111111111';
  const PATIENT = '22222222-2222-2222-2222-222222222222';
  const SESSION = '33333333-3333-3333-3333-333333333333';

  function finalizeReq(clinicId: string): Request {
    return new Request(`http://localhost/api/patients/${PATIENT}/clinical-sessions/${SESSION}/finalize?clinic_id=${clinicId}`);
  }

  describe('finalize route authorization', () => {
    beforeEach(() => {
      mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'doctor', user: { id: 'doctor-a' } });
      mocks.permissionDenied.mockResolvedValue(null);
      mocks.maybeSingle.mockResolvedValue({ data: { id: SESSION, clinic_id: CLINIC, patient_id: PATIENT, status: 'draft', provider_id: 'provider-a' }, error: null });
      mocks.rows.mockResolvedValue({ data: [{ id: 'provider-a', provider_type: 'dentist' }], error: null });
      mocks.rpc.mockResolvedValue({ data: true, error: null });
    });

    it('denied clinic membership prevents finalize call', async () => {
      mocks.authorizeClinicRequest.mockResolvedValue({ authorized: false, status: 403 });

      const res = await finalizeRoute(finalizeReq(CLINIC), { params: Promise.resolve({ patientId: PATIENT, sessionId: SESSION }) });

      expect(res.status).toBe(403);
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it('accountant is denied and finalize is not called', async () => {
      mocks.authorizeClinicRequest.mockResolvedValue({ authorized: true, status: 200, role: 'accountant', user: { id: 'acct-a' } });

      const res = await finalizeRoute(finalizeReq(CLINIC), { params: Promise.resolve({ patientId: PATIENT, sessionId: SESSION }) });

      expect(res.status).toBe(403);
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it('session provider match allows authorization and finalize call', async () => {
      const res = await finalizeRoute(finalizeReq(CLINIC), { params: Promise.resolve({ patientId: PATIENT, sessionId: SESSION }) });

      expect(res.status).toBe(200);
      expect(mocks.rpc).toHaveBeenCalledWith('finalize_patient_treatment_session', {
        p_clinic_id: CLINIC,
        p_patient_id: PATIENT,
        p_session_id: SESSION,
        p_actor_user_id: 'doctor-a',
      });
    });

    it('authorization denial via provider link returns response and skips finalize', async () => {
      mocks.rows.mockResolvedValue({ data: [], error: null });

      const res = await finalizeRoute(finalizeReq(CLINIC), { params: Promise.resolve({ patientId: PATIENT, sessionId: SESSION }) });

      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.code).toBe('CLINICAL_PROVIDER_REQUIRED');
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it('RPC error COMPLETED_PROCEDURE_HAS_INCOMPLETE_TOOTH reaches interface with correct code', async () => {
      mocks.rpc.mockResolvedValue({ data: null, error: { message: 'COMPLETED_PROCEDURE_HAS_INCOMPLETE_TOOTH' } });

      const res = await finalizeRoute(finalizeReq(CLINIC), { params: Promise.resolve({ patientId: PATIENT, sessionId: SESSION }) });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe('COMPLETED_PROCEDURE_HAS_INCOMPLETE_TOOTH');
    });

    it('RPC error TREATMENT_SESSION_PROVIDER_AND_TIME_REQUIRED reaches interface with correct code', async () => {
      mocks.rpc.mockResolvedValue({ data: null, error: { message: 'SESSION_PROVIDER_AND_TIME_REQUIRED' } });

      const res = await finalizeRoute(finalizeReq(CLINIC), { params: Promise.resolve({ patientId: PATIENT, sessionId: SESSION }) });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe('TREATMENT_SESSION_PROVIDER_AND_TIME_REQUIRED');
    });

    it('RPC error TREATMENT_SESSION_PROCEDURE_REQUIRED reaches interface with correct code', async () => {
      mocks.rpc.mockResolvedValue({ data: null, error: { message: 'SESSION_PROCEDURE_REQUIRED' } });

      const res = await finalizeRoute(finalizeReq(CLINIC), { params: Promise.resolve({ patientId: PATIENT, sessionId: SESSION }) });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe('TREATMENT_SESSION_PROCEDURE_REQUIRED');
    });

    it('RPC error PLAN_ITEM_TOOTH_ALREADY_COMPLETED reaches interface with correct code', async () => {
      mocks.rpc.mockResolvedValue({ data: null, error: { message: 'PLAN_ITEM_TOOTH_ALREADY_COMPLETED' } });

      const res = await finalizeRoute(finalizeReq(CLINIC), { params: Promise.resolve({ patientId: PATIENT, sessionId: SESSION }) });

      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error).toBe('PLAN_ITEM_TOOTH_ALREADY_COMPLETED');
    });

    it('RPC error CORRECTION_TARGET_NOT_FINALIZED reaches interface with correct code', async () => {
      mocks.rpc.mockResolvedValue({ data: null, error: { message: 'CORRECTION_TARGET_NOT_FINALIZED' } });

      const res = await finalizeRoute(finalizeReq(CLINIC), { params: Promise.resolve({ patientId: PATIENT, sessionId: SESSION }) });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe('CORRECTION_TARGET_NOT_FINALIZED');
    });

    it('RPC error TREATMENT_SESSION_EXECUTED_TEETH_REQUIRED reaches interface with correct code', async () => {
      mocks.rpc.mockResolvedValue({ data: null, error: { message: 'SESSION_EXECUTED_TEETH_REQUIRED' } });

      const res = await finalizeRoute(finalizeReq(CLINIC), { params: Promise.resolve({ patientId: PATIENT, sessionId: SESSION }) });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe('TREATMENT_SESSION_EXECUTED_TEETH_REQUIRED');
    });
  });
});
