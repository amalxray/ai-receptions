import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { authorizeClinicRequest } from '@/lib/services/clinicAuthorization';
import { permissionDenied } from '@/lib/services/permissionGate';
import { writeAuditLog } from '@/lib/services/auditService';
import { logEvent } from '@/lib/server/logging';
import { clinicHasActivity } from '@/lib/services/clinicActivities';
import type { TreatmentSessionDraftInput } from '@/lib/patients/clinicalSessions';
import type { PrescriptionDraftInput } from '@/lib/patients/prescriptions';

export type SessionPermission = 'manage_clinical_sessions' | 'approve_clinical_sessions' | 'correct_clinical_sessions';
export type PrescriptionPermission = 'manage_prescriptions' | 'issue_prescriptions' | 'discontinue_prescriptions';
type PermissionAccess = { response: NextResponse | null; userId: string | null; providerId: string | null; providerType: string | null };

async function authorizeProviderAction(request: Request, clinicId: string, permission: string, allowedProviderTypes: readonly string[], selectedProviderId?: string): Promise<PermissionAccess> {
  const authorization = await authorizeClinicRequest(request, clinicId);
  if (!authorization.authorized) return {
    response: NextResponse.json({ error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' }, { status: authorization.status }),
    userId: null, providerId: null, providerType: null,
  };
  // Finance membership must never become clinical authority through a stale
  // provider row or an explicit permission override. Keep finance separate
  // from every write path in this medical-record service.
  if (authorization.role === 'accountant') return {
    response: NextResponse.json({ error: 'CLINICAL_ACTION_NOT_ALLOWED_FOR_ACCOUNTANT' }, { status: 403 }),
    userId: null, providerId: null, providerType: null,
  };
  const denied = await permissionDenied(request, clinicId, permission as never);
  if (denied) return { response: denied, userId: null, providerId: null, providerType: null };
  if (permission === 'approve_clinical_sessions') {
    if (authorization.role !== 'doctor') return {
      response: NextResponse.json({
        error: 'اعتماد الإجراءات السريرية متاح للطبيب المخوّل صراحةً فقط.',
        code: 'CLINICAL_APPROVER_REQUIRED',
      }, { status: 403 }),
      userId: null, providerId: null, providerType: null,
    };
    // The approving account is the audit actor. The session's provider_id is
    // the responsible clinician and is deliberately independent of this link.
    return { response: null, userId: authorization.user.id, providerId: null, providerType: null };
  }
  const { data, error } = await supabaseAdmin
    .from('providers')
    .select('id,provider_type')
    .eq('clinic_id', clinicId)
    .eq('user_id', authorization.user.id)
    .is('deleted_at', null)
    .order('id', { ascending: true });
  if (error) {
    logEvent('clinical_provider_lookup_failed', {
      clinic_id: clinicId,
      user_id: authorization.user.id,
      permission,
      error: error.message,
    }, 'error');
    return {
      response: NextResponse.json({
        error: 'تعذر التحقق من ربط حسابك بمقدم خدمة سريري في هذه العيادة. راجع إعدادات الفريق أو اتصل بالدعم.',
        code: 'CLINICAL_PROVIDER_LOOKUP_FAILED',
      }, { status: 503 }),
      userId: null, providerId: null, providerType: null,
    };
  }
  const providers = (Array.isArray(data) ? data : data ? [data] : []).filter((provider: { provider_type: string }) =>
    allowedProviderTypes.includes(String(provider.provider_type))
    && (!selectedProviderId || String((provider as unknown as { id: string }).id) === selectedProviderId)
  );
  if (providers.length === 0) return {
    response: NextResponse.json({
      error: 'حسابك غير مرتبط بمقدم خدمة سريري نشط في هذه العيادة. اطلب من مسؤول العيادة ربط حسابك بطبيب أو ممارس سريري مخول.',
      code: 'CLINICAL_PROVIDER_REQUIRED',
    }, { status: 403 }),
    userId: null, providerId: null, providerType: null,
  };
  if (providers.length > 1) return {
    response: NextResponse.json({
      error: 'يوجد أكثر من ربط سريري لحسابك في هذه العيادة. راجع إعدادات الفريق وحدد الربط النشط الصحيح.',
      code: 'PROVIDER_LINK_AMBIGUOUS',
    }, { status: 409 }),
    userId: null, providerId: null, providerType: null,
  };
  const provider = providers[0] as { id: string; provider_type: string };
  return { response: null, userId: authorization.user.id, providerId: String(provider.id), providerType: String(provider.provider_type) };
}

export function authorizeTreatmentSessionAction(request: Request, clinicId: string, permission: SessionPermission, selectedProviderId?: string) {
  const types = permission === 'manage_clinical_sessions' ? ['dentist', 'hygienist', 'staff'] : ['dentist', 'hygienist'];
  return authorizeProviderAction(request, clinicId, permission, types, selectedProviderId);
}

export function authorizePrescriptionAction(request: Request, clinicId: string, permission: PrescriptionPermission) {
  const types = permission === 'manage_prescriptions' ? ['dentist', 'hygienist', 'staff'] : ['dentist'];
  return authorizeProviderAction(request, clinicId, permission, types);
}

export async function patientInDentalClinic(clinicId: string, patientId: string) {
  const patientResult = await supabaseAdmin.from('patients').select('id').eq('clinic_id', clinicId).eq('id', patientId).is('deleted_at', null).maybeSingle();
  if (patientResult.error) throw new Error('PATIENT_SCOPE_LOOKUP_FAILED');
  if (!patientResult.data) throw new Error('PATIENT_NOT_FOUND');
  if (!(await clinicHasActivity(clinicId, 'clinic'))) throw new Error('CLINICAL_RECORDS_NOT_AVAILABLE_FOR_NON_CLINIC');
}

export async function providerInClinic(clinicId: string, providerId: string, allowedTypes: readonly string[]) {
  const { data, error } = await supabaseAdmin.from('providers').select('id,provider_type').eq('clinic_id', clinicId).eq('id', providerId).is('deleted_at', null).maybeSingle();
  if (error) throw new Error('CLINICAL_PROVIDER_LOOKUP_FAILED');
  if (!data || !allowedTypes.includes(String(data.provider_type))) throw new Error('CLINICAL_PROVIDER_REQUIRED');
  return String(data.provider_type);
}

export async function requireSessionInPatientScope(clinicId: string, patientId: string, sessionId: string) {
  const { data, error } = await supabaseAdmin.from('patient_treatment_sessions').select('id,clinic_id,patient_id,status,session_group_id,revision_number,provider_id,occurred_at').eq('clinic_id', clinicId).eq('patient_id', patientId).eq('id', sessionId).maybeSingle();
  if (error) throw new Error('TREATMENT_SESSION_LOOKUP_FAILED');
  if (!data || String(data.patient_id ?? '') !== patientId || String(data.clinic_id ?? '') !== clinicId) throw new Error('TREATMENT_SESSION_NOT_FOUND');
  return data;
}

export async function getPatientClinicalSessions(clinicId: string, patientId: string, sessionId?: string) {
  let query = supabaseAdmin.from('patient_treatment_sessions').select('*').eq('clinic_id', clinicId).eq('patient_id', patientId).order('occurred_at', { ascending: false }).order('created_at', { ascending: false });
  if (sessionId) query = query.eq('id', sessionId);
  const { data: sessions, error } = await query;
  if (error) throw new Error('TREATMENT_SESSION_READ_FAILED');
  const rows = sessions ?? [];
  if (!rows.length) return [];
  const ids = rows.map((row: { id: string }) => String(row.id));
  const [proceduresResult, eventsResult, filesResult] = await Promise.all([
    supabaseAdmin.from('patient_treatment_session_procedures').select('*').eq('clinic_id', clinicId).in('session_id', ids).order('sort_order'),
    supabaseAdmin.from('patient_treatment_session_events').select('*').eq('clinic_id', clinicId).in('session_id', ids).order('occurred_at', { ascending: true }),
    supabaseAdmin.from('patient_treatment_session_files').select('*,medical_files(id,file_type,mime_type,original_filename,medical_category,created_at,deleted_at)').eq('clinic_id', clinicId).in('session_id', ids).order('attached_at'),
  ]);
  if (proceduresResult.error) throw new Error('TREATMENT_SESSION_PROCEDURES_READ_FAILED');
  if (eventsResult.error) throw new Error('TREATMENT_SESSION_EVENTS_READ_FAILED');
  if (filesResult.error) throw new Error('TREATMENT_SESSION_FILES_READ_FAILED');
  const procedures = proceduresResult.data ?? [];
  const procedureIds = procedures.map((row: { id: string }) => String(row.id));
  const teethResult = procedureIds.length ? await supabaseAdmin.from('patient_treatment_session_procedure_teeth').select('*').eq('clinic_id', clinicId).in('procedure_id', procedureIds).order('tooth_number') : { data: [], error: null };
  if (teethResult.error) throw new Error('TREATMENT_SESSION_TEETH_READ_FAILED');
  const teethByProcedure = new Map<string, Record<string, unknown>[]>();
  for (const tooth of teethResult.data ?? []) {
    const key = String((tooth as { procedure_id: string }).procedure_id);
    teethByProcedure.set(key, [...(teethByProcedure.get(key) ?? []), tooth as Record<string, unknown>]);
  }
  return rows.map((row: Record<string, unknown>) => {
    const id = String(row.id);
    return {
      ...row,
      procedures: procedures.filter((procedure: { session_id: string }) => String(procedure.session_id) === id).map((procedure: Record<string, unknown>) => ({ ...procedure, tooth_executions: teethByProcedure.get(String(procedure.id)) ?? [] })),
      events: (eventsResult.data ?? []).filter((event: { session_id: string }) => String(event.session_id) === id),
      files: (filesResult.data ?? []).filter((file: { session_id: string }) => String(file.session_id) === id),
    };
  });
}

export async function saveTreatmentSessionDraft(params: { mode: 'create' | 'update' | 'correction'; clinicId: string; patientId: string; actorUserId: string; sessionId?: string; targetSessionId?: string; input: TreatmentSessionDraftInput }) {
  if (params.mode === 'update') await requireSessionInPatientScope(params.clinicId, params.patientId, params.sessionId!);
  if (params.mode === 'correction') await requireSessionInPatientScope(params.clinicId, params.patientId, params.targetSessionId!);
  await providerInClinic(params.clinicId, params.input.provider_id, ['dentist', 'hygienist']);
  for (const procedure of params.input.procedures) {
    if (procedure.service_id) {
      const { data, error } = await supabaseAdmin.from('clinic_services').select('id,name,active,deleted_at').eq('clinic_id', params.clinicId).eq('id', procedure.service_id).maybeSingle();
      if (error) throw new Error('SESSION_SERVICE_LOOKUP_FAILED');
      if (!data) throw new Error('SESSION_SERVICE_NOT_FOUND');
      if (!data.active || data.deleted_at) throw new Error('SESSION_SERVICE_INACTIVE');
    }
    if (procedure.plan_item_id) {
      const { data: item, error } = await supabaseAdmin.from('patient_treatment_plan_items').select('id,plan_id,version_id,tooth_assignment').eq('clinic_id', params.clinicId).eq('id', procedure.plan_item_id).eq('plan_id', procedure.plan_id).eq('version_id', procedure.plan_version_id).maybeSingle();
      if (error) throw new Error('PLAN_ITEM_LOOKUP_FAILED');
      if (!item) throw new Error('PLAN_ITEM_NOT_FOUND');
      if (item.tooth_assignment?.scope === 'teeth' && procedure.tooth_assignment.scope === 'teeth') {
        const planned = new Set<number>(item.tooth_assignment.tooth_numbers as number[]);
        if (procedure.tooth_assignment.tooth_numbers.some((number) => !planned.has(number))) throw new Error('EXECUTED_TEETH_OUTSIDE_APPROVED_PLAN_ITEM');
      } else if (item.tooth_assignment?.scope === 'full_mouth' && procedure.tooth_assignment.scope !== 'full_mouth') {
        throw new Error('FULL_MOUTH_PLAN_ITEM_REQUIRES_FULL_MOUTH_EXECUTION');
      }
    }
  }
  const payload = {
    ...params.input,
    procedures: params.input.procedures.map((procedure, sort_order) => ({ ...procedure, sort_order, tooth_executions: procedure.tooth_executions.map((tooth) => ({ ...tooth, performed_at: tooth.performed_at ?? null })) })),
  };
  const { data, error } = await supabaseAdmin.rpc('save_patient_treatment_session_draft', {
    p_mode: params.mode, p_clinic_id: params.clinicId, p_patient_id: params.patientId, p_actor_user_id: params.actorUserId,
    p_session_id: params.sessionId ?? null, p_target_session_id: params.targetSessionId ?? null, p_payload: payload,
  });
  if (error) {
    const known = ['SESSION_DRAFT_NOT_FOUND','SESSION_CORRECTION_TARGET_REQUIRED','CORRECTION_TARGET_NOT_FINALIZED','SESSION_CORRECTION_REASON_REQUIRED','SESSION_CORRECTION_REVISION_MISMATCH','INVALID_TREATMENT_SESSION_PROCEDURES','TREATMENT_PLAN_VERSION_NOT_APPROVED','EXECUTED_TEETH_OUTSIDE_APPROVED_PLAN_ITEM','FULL_MOUTH_PLAN_ITEM_REQUIRES_FULL_MOUTH_EXECUTION'];
    const found = known.find((code) => error.message.includes(code));
    throw new Error(found ?? 'TREATMENT_SESSION_SAVE_FAILED');
  }
  if (typeof data !== 'string') throw new Error('TREATMENT_SESSION_SAVE_FAILED');
  await writeAuditLog({ clinicId: params.clinicId, actorUserId: params.actorUserId, action: params.mode === 'create' ? 'clinical_session_draft_created' : params.mode === 'correction' ? 'clinical_session_correction_draft_created' : 'clinical_session_draft_updated', resourceType: 'patient_treatment_sessions', resourceId: data, metadata: { patient_id: params.patientId, procedure_count: payload.procedures.length } });
  return data;
}

export async function finalizeTreatmentSession(clinicId: string, patientId: string, sessionId: string, actorUserId: string) {
  const { data, error } = await supabaseAdmin.rpc('finalize_patient_treatment_session', { p_clinic_id: clinicId, p_patient_id: patientId, p_session_id: sessionId, p_actor_user_id: actorUserId });
  if (error) throw new Error(error.message.includes('PLAN_ITEM_TOOTH_ALREADY_COMPLETED') ? 'PLAN_ITEM_TOOTH_ALREADY_COMPLETED' : error.message.includes('SESSION_PROVIDER_AND_TIME_REQUIRED') ? 'TREATMENT_SESSION_PROVIDER_AND_TIME_REQUIRED' : error.message.includes('SESSION_PROCEDURE_REQUIRED') ? 'TREATMENT_SESSION_PROCEDURE_REQUIRED' : error.message.includes('SESSION_EXECUTED_TEETH_REQUIRED') ? 'TREATMENT_SESSION_EXECUTED_TEETH_REQUIRED' : error.message.includes('CORRECTION_TARGET_NOT_FINALIZED') ? 'CORRECTION_TARGET_NOT_FINALIZED' : 'TREATMENT_SESSION_FINALIZE_FAILED');
  if (data !== true) throw new Error('TREATMENT_SESSION_NOT_DRAFT');
  await writeAuditLog({ clinicId, actorUserId, action: 'clinical_session_finalized', resourceType: 'patient_treatment_sessions', resourceId: sessionId, metadata: { patient_id: patientId } });
}

export async function attachMedicalFileToSession(clinicId: string, patientId: string, sessionId: string, fileId: string, actorUserId: string, note: string) {
  const session = await requireSessionInPatientScope(clinicId, patientId, sessionId);
  if (session.status !== 'draft' && session.status !== 'finalized') throw new Error('FINALIZED_SESSION_IMMUTABLE');
  const { data: file, error } = await supabaseAdmin.from('medical_files').select('id').eq('clinic_id', clinicId).eq('patient_id', patientId).eq('id', fileId).is('deleted_at', null).maybeSingle();
  if (error) throw new Error('SESSION_FILE_LOOKUP_FAILED');
  if (!file) throw new Error('SESSION_FILE_NOT_FOUND');
  const { error: insertError } = await supabaseAdmin.from('patient_treatment_session_files').insert({ clinic_id: clinicId, patient_id: patientId, session_id: sessionId, medical_file_id: fileId, attachment_note: note, attached_by: actorUserId });
  if (insertError) throw new Error(insertError.code === '23505' ? 'SESSION_FILE_ALREADY_ATTACHED' : 'SESSION_FILE_ATTACH_FAILED');
  await writeAuditLog({ clinicId, actorUserId, action: 'clinical_session_file_attached', resourceType: 'patient_treatment_session_files', resourceId: fileId, metadata: { patient_id: patientId, session_id: sessionId } });
}

export async function getPlanExecutionProgress(clinicId: string, patientId: string) {
  const { data: plans, error: planError } = await supabaseAdmin.from('patient_treatment_plans').select('id').eq('clinic_id', clinicId).eq('patient_id', patientId);
  if (planError) throw new Error('PLAN_PROGRESS_READ_FAILED');
  const ids = (plans ?? []).map((plan: { id: string }) => plan.id);
  if (!ids.length) return [];
  const { data, error } = await supabaseAdmin.from('patient_treatment_plan_execution_progress').select('*').eq('clinic_id', clinicId).in('plan_id', ids);
  if (error) throw new Error('PLAN_PROGRESS_READ_FAILED');
  return data ?? [];
}

export async function requirePrescriptionInPatientScope(clinicId: string, patientId: string, prescriptionId: string) {
  const { data, error } = await supabaseAdmin.from('patient_prescriptions').select('id,clinic_id,patient_id,current_version_id,created_at').eq('clinic_id', clinicId).eq('patient_id', patientId).eq('id', prescriptionId).maybeSingle();
  if (error) throw new Error('PRESCRIPTION_LOOKUP_FAILED');
  if (!data || String(data.patient_id ?? '') !== patientId || String(data.clinic_id ?? '') !== clinicId) throw new Error('PRESCRIPTION_NOT_FOUND');
  return data;
}

export async function getPatientPrescriptions(clinicId: string, patientId: string, prescriptionId?: string) {
  let query = supabaseAdmin.from('patient_prescriptions').select('*').eq('clinic_id', clinicId).eq('patient_id', patientId).order('created_at', { ascending: false });
  if (prescriptionId) query = query.eq('id', prescriptionId);
  const { data: prescriptions, error } = await query;
  if (error) throw new Error('PRESCRIPTIONS_READ_FAILED');
  const rows = prescriptions ?? [];
  if (!rows.length) return [];
  const ids = rows.map((row: { id: string }) => String(row.id));
  const [versionsResult, eventsResult] = await Promise.all([
    supabaseAdmin.from('patient_prescription_versions').select('*').eq('clinic_id', clinicId).eq('patient_id', patientId).in('prescription_id', ids).order('version_number', { ascending: false }),
    supabaseAdmin.from('patient_prescription_events').select('*').eq('clinic_id', clinicId).in('prescription_id', ids).order('occurred_at', { ascending: false }),
  ]);
  if (versionsResult.error) throw new Error('PRESCRIPTION_VERSIONS_READ_FAILED');
  if (eventsResult.error) throw new Error('PRESCRIPTION_EVENTS_READ_FAILED');
  const versions = versionsResult.data ?? [];
  const versionIds = versions.map((row: { id: string }) => String(row.id));
  const itemsResult = versionIds.length ? await supabaseAdmin.from('patient_prescription_items').select('*').eq('clinic_id', clinicId).in('version_id', versionIds).order('sort_order') : { data: [], error: null };
  if (itemsResult.error) throw new Error('PRESCRIPTION_ITEMS_READ_FAILED');
  return rows.map((row: Record<string, unknown>) => ({
    ...row,
    versions: versions.filter((version: { prescription_id: string }) => String(version.prescription_id) === String(row.id)).map((version: Record<string, unknown>) => ({ ...version, items: (itemsResult.data ?? []).filter((item: { version_id: string }) => String(item.version_id) === String(version.id)), events: (eventsResult.data ?? []).filter((event: { version_id: string }) => String(event.version_id) === String(version.id)) })),
    events: (eventsResult.data ?? []).filter((event: { prescription_id: string }) => String(event.prescription_id) === String(row.id)),
  }));
}

export async function savePrescriptionDraft(params: { mode: 'create' | 'update' | 'amend'; clinicId: string; patientId: string; actorUserId: string; prescriptionId?: string; baseVersionId?: string; input: PrescriptionDraftInput }) {
  if (params.input.provider_id) await providerInClinic(params.clinicId, params.input.provider_id, ['dentist']);
  if (params.input.session_id) {
    const { data: session, error } = await supabaseAdmin.from('patient_treatment_sessions').select('id,status').eq('clinic_id', params.clinicId).eq('patient_id', params.patientId).eq('id', params.input.session_id).maybeSingle();
    if (error) throw new Error('PRESCRIPTION_SESSION_LOOKUP_FAILED');
    if (!session) throw new Error('PRESCRIPTION_SESSION_NOT_FOUND');
  }
  const { data, error } = await supabaseAdmin.rpc('save_patient_prescription_draft', {
    p_mode: params.mode,p_clinic_id: params.clinicId,p_patient_id: params.patientId,p_actor_user_id: params.actorUserId,
    p_prescription_id: params.prescriptionId ?? null,p_base_version_id: params.baseVersionId ?? null,
    p_payload: { ...params.input, items: params.input.items.map((item, sort_order) => ({ ...item, sort_order })) },
  });
  if (error) {
    const known = ['PRESCRIPTION_ITEMS_REQUIRED','PRESCRIPTION_NOT_FOUND','PRESCRIPTION_DRAFT_NOT_FOUND','PRESCRIPTION_BASE_VERSION_REQUIRED','PRESCRIPTION_BASE_VERSION_NOT_ISSUED'];
    const code = known.find((candidate) => error.message.includes(candidate));
    throw new Error(code ?? 'PRESCRIPTION_SAVE_FAILED');
  }
  const result = Array.isArray(data) ? data[0] : data;
  if (!result?.prescription_id || !result?.version_id) throw new Error('PRESCRIPTION_SAVE_FAILED');
  await writeAuditLog({ clinicId: params.clinicId, actorUserId: params.actorUserId, action: params.mode === 'create' ? 'prescription_draft_created' : params.mode === 'amend' ? 'prescription_amendment_draft_created' : 'prescription_draft_updated', resourceType: 'patient_prescriptions', resourceId: String(result.prescription_id), metadata: { patient_id: params.patientId, version_id: String(result.version_id) } });
  return { prescriptionId: String(result.prescription_id), versionId: String(result.version_id), versionNumber: Number(result.version_number) };
}

export async function issuePrescription(clinicId: string, patientId: string, prescriptionId: string, versionId: string, actorUserId: string, providerId: string) {
  const { data, error } = await supabaseAdmin.rpc('issue_patient_prescription_version', { p_clinic_id: clinicId,p_patient_id: patientId,p_prescription_id: prescriptionId,p_version_id: versionId,p_actor_user_id: actorUserId,p_provider_id: providerId });
  if (error) throw new Error(error.message.includes('PRESCRIPTION_SESSION_NOT_FINALIZED') ? 'PRESCRIPTION_SESSION_NOT_FINALIZED' : error.message.includes('PRESCRIBER_NOT_AUTHORIZED') ? 'PRESCRIBER_NOT_AUTHORIZED' : error.message.includes('PRESCRIPTION_ITEMS_REQUIRED') ? 'PRESCRIPTION_ITEMS_REQUIRED' : 'PRESCRIPTION_ISSUE_FAILED');
  if (data !== true) throw new Error('PRESCRIPTION_VERSION_NOT_DRAFT');
  await writeAuditLog({ clinicId, actorUserId, action: 'prescription_issued', resourceType: 'patient_prescription_versions', resourceId: versionId, metadata: { patient_id: patientId,prescription_id: prescriptionId } });
}

export async function discontinuePrescription(clinicId: string, patientId: string, prescriptionId: string, versionId: string, itemId: string | null, actorUserId: string, providerId: string, reason: string) {
  const { data, error } = await supabaseAdmin.rpc('record_patient_prescription_discontinuation', { p_clinic_id: clinicId,p_patient_id: patientId,p_prescription_id: prescriptionId,p_version_id: versionId,p_item_id: itemId,p_actor_user_id: actorUserId,p_provider_id: providerId,p_reason: reason });
  if (error) throw new Error(error.message.includes('DISCONTINUATION_REASON_REQUIRED') ? 'DISCONTINUATION_REASON_REQUIRED' : error.message.includes('PRESCRIPTION_ITEM_NOT_FOUND') ? 'PRESCRIPTION_ITEM_NOT_FOUND' : error.message.includes('ISSUED_PRESCRIPTION_NOT_FOUND') ? 'ISSUED_PRESCRIPTION_NOT_FOUND' : 'PRESCRIPTION_DISCONTINUE_FAILED');
  if (typeof data !== 'string') throw new Error('PRESCRIPTION_DISCONTINUE_FAILED');
  await writeAuditLog({ clinicId, actorUserId, action: 'prescription_discontinued', resourceType: 'patient_prescription_events', resourceId: data, metadata: { patient_id: patientId,prescription_id: prescriptionId,version_id: versionId,item_id: itemId } });
}
