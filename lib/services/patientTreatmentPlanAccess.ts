import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { permissionDenied } from '@/lib/services/permissionGate';
import { authorizeClinicalPlanAction, authorizeTreatmentEstimateAction } from '@/lib/services/patientTreatmentPlans';

export async function requirePatientRead(request: Request, clinicId: string) {
  return permissionDenied(request, clinicId, 'view_patients');
}

export async function requireClinicalPlanWrite(request: Request, clinicId: string, action: 'manage_treatment_plans' | 'approve_treatment_plans') {
  const access = await authorizeClinicalPlanAction(request, clinicId, action);
  return access;
}

export async function requireEstimateWrite(request: Request, clinicId: string) {
  return authorizeTreatmentEstimateAction(request, clinicId);
}

export function isSupportedTreatmentPlanActivity(activityType: unknown): activityType is 'clinic' {
  return activityType === 'clinic';
}

export async function requireDentalPatient(clinicId: string, patientId: string) {
  const [{ data: patient, error: patientError }, { data: clinic, error: clinicError }] = await Promise.all([
    supabaseAdmin.from('patients').select('id').eq('clinic_id', clinicId).eq('id', patientId).is('deleted_at', null).maybeSingle(),
    supabaseAdmin.from('clinics').select('id, activity_type').eq('id', clinicId).is('deleted_at', null).maybeSingle(),
  ]);
  if (patientError || clinicError) {
    return { response: NextResponse.json({ error: 'PATIENT_SCOPE_LOOKUP_FAILED' }, { status: 503 }), patientExists: false };
  }
  if (!patient || !clinic) {
    return { response: NextResponse.json({ error: 'PATIENT_NOT_FOUND' }, { status: 404 }), patientExists: false };
  }
  if (!isSupportedTreatmentPlanActivity(clinic.activity_type)) {
    return { response: NextResponse.json({ error: 'TREATMENT_PLANS_NOT_AVAILABLE_FOR_NON_CLINIC' }, { status: 409 }), patientExists: true };
  }
  return { response: null, patientExists: true };
}

export async function requirePlanInPatientScope(clinicId: string, patientId: string, planId: string) {
  const { data, error } = await supabaseAdmin
    .from('patient_treatment_plans')
    .select('id')
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
    .eq('id', planId)
    .maybeSingle();
  if (error) return { response: NextResponse.json({ error: 'PLAN_SCOPE_LOOKUP_FAILED' }, { status: 503 }), exists: false };
  if (!data) return { response: NextResponse.json({ error: 'PLAN_NOT_FOUND' }, { status: 404 }), exists: false };
  return { response: null, exists: true };
}

export async function requireVersionInPlanScope(clinicId: string, planId: string, versionId: string) {
  const { data, error } = await supabaseAdmin
    .from('patient_treatment_plan_versions')
    .select('id, status, currency, total')
    .eq('clinic_id', clinicId)
    .eq('plan_id', planId)
    .eq('id', versionId)
    .maybeSingle();
  if (error) return { response: NextResponse.json({ error: 'PLAN_VERSION_LOOKUP_FAILED' }, { status: 503 }), version: null };
  if (!data) return { response: NextResponse.json({ error: 'PLAN_VERSION_NOT_FOUND' }, { status: 404 }), version: null };
  return { response: null, version: data };
}

export async function requireConsentFilesInPatientScope(clinicId: string, patientId: string, ids: Array<string | null | undefined>) {
  const fileIds = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  if (!fileIds.length) return null;
  const { data, error } = await supabaseAdmin
    .from('medical_files')
    .select('id')
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
    .is('deleted_at', null)
    .in('id', fileIds);
  if (error) return NextResponse.json({ error: 'CONSENT_FILE_LOOKUP_FAILED' }, { status: 503 });
  const found = new Set((data ?? []).map((row: { id: string }) => row.id));
  if (fileIds.some((id) => !found.has(id))) {
    return NextResponse.json({ error: 'CONSENT_FILE_NOT_FOUND_IN_PATIENT_SCOPE' }, { status: 404 });
  }
  return null;
}

