import { NextResponse } from 'next/server';
import { z } from 'zod';
import { treatmentPlanDraftInputSchema } from '@/lib/patients/treatmentPlans';
import { authorizeClinicalPlanAction, authorizeTreatmentEstimateAction, persistTreatmentPlanDraft, treatmentDraftNeedsEstimatePermission } from '@/lib/services/patientTreatmentPlans';
import { requireDentalPatient, requirePlanInPatientScope } from '@/lib/services/patientTreatmentPlanAccess';

const uuidSchema = z.string().uuid();

function failure(error: unknown) {
  const code = error instanceof Error ? error.message : 'PLAN_VERSION_CREATE_FAILED';
  const status = code === 'TREATMENT_ESTIMATE_PERMISSION_REQUIRED' ? 403
    : code === 'PLAN_NOT_FOUND' ? 404
      : code === 'PLAN_VERSION_ALREADY_OPEN' ? 409
        : code === 'PLAN_ESTIMATE_REQUIRED' || code === 'DISCOUNT_EXCEEDS_SUBTOTAL' || code === 'PLAN_AMOUNT_OUT_OF_RANGE' || code === 'INVALID_PLAN_QUANTITY' ? 400
          : 500;
  return NextResponse.json({ error: code }, { status });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ patientId: string; planId: string }> },
) {
  try {
    const { patientId, planId } = await params;
    if (![patientId, planId].every((id) => uuidSchema.safeParse(id).success)) {
      return NextResponse.json({ error: 'PLAN_NOT_FOUND' }, { status: 404 });
    }
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (!uuidSchema.safeParse(clinicId).success) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
    const access = await authorizeClinicalPlanAction(request, clinicId, 'manage_treatment_plans');
    if (access.response) return access.response;
    const patient = await requireDentalPatient(clinicId, patientId);
    if (patient.response) return patient.response;
    const plan = await requirePlanInPatientScope(clinicId, patientId, planId);
    if (plan.response) return plan.response;

    const payload = await request.json().catch(() => null);
    const parsed = treatmentPlanDraftInputSchema.safeParse(payload);
    if (!parsed.success) return NextResponse.json({ error: 'INVALID_PLAN_DRAFT', details: parsed.error.flatten() }, { status: 400 });
    let allowManualEstimate = false;
    if (treatmentDraftNeedsEstimatePermission(parsed.data)) {
      const estimateAccess = await authorizeTreatmentEstimateAction(request, clinicId);
      if (estimateAccess.response) return estimateAccess.response;
      allowManualEstimate = true;
    }
    const result = await persistTreatmentPlanDraft({
      mode: 'revise', clinicId, patientId, actorUserId: access.userId!, planId, input: parsed.data, allowManualEstimate,
    });
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
