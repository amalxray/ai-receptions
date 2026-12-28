import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { authorizeClinicalPlanAction } from '@/lib/services/patientTreatmentPlans';
import { requireDentalPatient, requirePlanInPatientScope } from '@/lib/services/patientTreatmentPlanAccess';
import { writeAuditLog } from '@/lib/services/auditService';

const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ patientId: string; planId: string; versionId: string }> },
) {
  const { patientId, planId, versionId } = await params;
  if (![patientId, planId, versionId].every((id) => uuidSchema.safeParse(id).success)) {
    return NextResponse.json({ error: 'PLAN_VERSION_NOT_FOUND' }, { status: 404 });
  }
  const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
  if (!uuidSchema.safeParse(clinicId).success) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
  const access = await authorizeClinicalPlanAction(request, clinicId, 'manage_treatment_plans');
  if (access.response) return access.response;
  const patient = await requireDentalPatient(clinicId, patientId);
  if (patient.response) return patient.response;
  const plan = await requirePlanInPatientScope(clinicId, patientId, planId);
  if (plan.response) return plan.response;

  const { data, error } = await supabaseAdmin.rpc('submit_patient_treatment_plan_version', {
    p_clinic_id: clinicId,
    p_patient_id: patientId,
    p_plan_id: planId,
    p_version_id: versionId,
  });
  if (error) {
    return NextResponse.json({ error: 'PLAN_SUBMIT_FAILED' }, { status: 500 });
  }
  if (data !== true) return NextResponse.json({ error: 'PLAN_DRAFT_NOT_FOUND_OR_ALREADY_SUBMITTED' }, { status: 409 });

  await writeAuditLog({
    clinicId,
    actorUserId: access.userId,
    action: 'treatment_plan_version_submitted',
    resourceType: 'patient_treatment_plan_versions',
    resourceId: versionId,
    metadata: { plan_id: planId, patient_id: patientId },
  });
  return NextResponse.json({ data: { status: 'pending_approval' } });
}
