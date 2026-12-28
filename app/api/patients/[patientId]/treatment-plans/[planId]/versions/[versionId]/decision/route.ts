import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { treatmentPlanDecisionSchema } from '@/lib/patients/treatmentPlans';
import { authorizeClinicalPlanAction } from '@/lib/services/patientTreatmentPlans';
import { requireConsentFilesInPatientScope, requireDentalPatient, requirePlanInPatientScope, requireVersionInPlanScope } from '@/lib/services/patientTreatmentPlanAccess';
import { writeAuditLog } from '@/lib/services/auditService';

const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ patientId: string; planId: string; versionId: string }> },
) {
  try {
    const { patientId, planId, versionId } = await params;
    if (![patientId, planId, versionId].every((id) => uuidSchema.safeParse(id).success)) {
      return NextResponse.json({ error: 'PLAN_VERSION_NOT_FOUND' }, { status: 404 });
    }
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (!uuidSchema.safeParse(clinicId).success) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });

    const access = await authorizeClinicalPlanAction(request, clinicId, 'approve_treatment_plans');
    if (access.response) return access.response;
    const patientScope = await requireDentalPatient(clinicId, patientId);
    if (patientScope.response) return patientScope.response;
    const planScope = await requirePlanInPatientScope(clinicId, patientId, planId);
    if (planScope.response) return planScope.response;
    const versionScope = await requireVersionInPlanScope(clinicId, planId, versionId);
    if (versionScope.response) return versionScope.response;
    if (versionScope.version?.status !== 'pending_approval') {
      return NextResponse.json({ error: 'PLAN_VERSION_NOT_PENDING_APPROVAL' }, { status: 409 });
    }

    const payload = await request.json().catch(() => null);
    const parsed = treatmentPlanDecisionSchema.safeParse(payload);
    if (!parsed.success) return NextResponse.json({ error: 'INVALID_PLAN_DECISION', details: parsed.error.flatten() }, { status: 400 });
    const fileError = await requireConsentFilesInPatientScope(clinicId, patientId, [parsed.data.consent_document_file_id, parsed.data.signature_file_id]);
    if (fileError) return fileError;

    const { data: patient, error: patientError } = await supabaseAdmin
      .from('patients')
      .select('full_name')
      .eq('clinic_id', clinicId)
      .eq('id', patientId)
      .is('deleted_at', null)
      .maybeSingle();
    if (patientError || !patient) return NextResponse.json({ error: 'PATIENT_NOT_FOUND' }, { status: 404 });

    const { data, error } = await supabaseAdmin.rpc('decide_patient_treatment_plan_version', {
      p_clinic_id: clinicId,
      p_patient_id: patientId,
      p_plan_id: planId,
      p_version_id: versionId,
      p_actor_user_id: access.userId,
      p_decision: parsed.data.decision,
      p_patient_name: String(patient.full_name ?? ''),
      p_consent_method: parsed.data.consent_method,
      p_consent_document_file_id: parsed.data.consent_document_file_id ?? null,
      p_signature_file_id: parsed.data.signature_file_id ?? null,
      p_note: parsed.data.note,
    });
    if (error) {
      const conflict = /PLAN_VERSION_NOT_PENDING|duplicate key/i.test(error.message);
      return NextResponse.json({ error: conflict ? 'PLAN_VERSION_ALREADY_DECIDED' : 'PLAN_DECISION_FAILED' }, { status: conflict ? 409 : 500 });
    }
    if (typeof data !== 'string') return NextResponse.json({ error: 'PLAN_DECISION_FAILED' }, { status: 500 });

    await writeAuditLog({
      clinicId,
      actorUserId: access.userId,
      action: parsed.data.decision === 'approved' ? 'treatment_plan_version_approved' : 'treatment_plan_version_declined',
      resourceType: 'patient_treatment_plan_approvals',
      resourceId: data,
      metadata: { plan_id: planId, version_id: versionId, patient_id: patientId },
    });
    return NextResponse.json({ data: { approval_id: data, decision: parsed.data.decision } }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'PLAN_DECISION_FAILED' }, { status: 500 });
  }
}
