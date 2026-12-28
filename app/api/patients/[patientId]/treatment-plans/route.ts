import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getPatientTreatmentPlans,
  persistTreatmentPlanDraft,
  treatmentDraftNeedsEstimatePermission,
} from '@/lib/services/patientTreatmentPlans';
import {
  authorizeClinicalPlanAction,
  authorizeTreatmentEstimateAction,
} from '@/lib/services/patientTreatmentPlans';
import { requireDentalPatient, requirePatientRead } from '@/lib/services/patientTreatmentPlanAccess';
import { treatmentPlanDraftInputSchema } from '@/lib/patients/treatmentPlans';

const uuidSchema = z.string().uuid();

function failure(error: unknown) {
  const code = error instanceof Error ? error.message : 'PLAN_REQUEST_FAILED';
  const status = code === 'TREATMENT_ESTIMATE_PERMISSION_REQUIRED' ? 403
    : code === 'PLAN_ESTIMATE_REQUIRED' || code === 'DISCOUNT_EXCEEDS_SUBTOTAL' || code === 'PLAN_AMOUNT_OUT_OF_RANGE' || code === 'INVALID_PLAN_QUANTITY' ? 400
      : code === 'PLAN_SERVICE_NOT_FOUND' || code === 'PLAN_SERVICE_INACTIVE' ? 400
        : code === 'PLAN_VERSION_ALREADY_OPEN' ? 409
          : 500;
  return NextResponse.json({ error: code }, { status });
}

export async function GET(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  try {
    const { patientId } = await params;
    if (!uuidSchema.safeParse(patientId).success) return NextResponse.json({ error: 'PATIENT_NOT_FOUND' }, { status: 404 });
    const url = new URL(request.url);
    const clinicId = url.searchParams.get('clinic_id') ?? '';
    if (!uuidSchema.safeParse(clinicId).success) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
    const denied = await requirePatientRead(request, clinicId);
    if (denied) return denied;
    const patient = await requireDentalPatient(clinicId, patientId);
    if (patient.response) return patient.response;
    const data = await getPatientTreatmentPlans(clinicId, patientId);
    return NextResponse.json({ data });
  } catch {
    return NextResponse.json({ error: 'PLAN_READ_FAILED' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  try {
    const { patientId } = await params;
    if (!uuidSchema.safeParse(patientId).success) return NextResponse.json({ error: 'PATIENT_NOT_FOUND' }, { status: 404 });
    const url = new URL(request.url);
    const clinicId = url.searchParams.get('clinic_id') ?? '';
    if (!uuidSchema.safeParse(clinicId).success) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });

    const access = await authorizeClinicalPlanAction(request, clinicId, 'manage_treatment_plans');
    if (access.response) return access.response;
    const patient = await requireDentalPatient(clinicId, patientId);
    if (patient.response) return patient.response;

    const payload = await request.json().catch(() => null);
    const parsed = treatmentPlanDraftInputSchema.safeParse(payload);
    if (!parsed.success) return NextResponse.json({ error: 'INVALID_PLAN_DRAFT', details: parsed.error.flatten() }, { status: 400 });

    const needsEstimatePermission = treatmentDraftNeedsEstimatePermission(parsed.data);
    let allowManualEstimate = false;
    if (needsEstimatePermission) {
      const estimateAccess = await authorizeTreatmentEstimateAction(request, clinicId);
      if (estimateAccess.response) return estimateAccess.response;
      allowManualEstimate = true;
    }

    const result = await persistTreatmentPlanDraft({
      mode: 'create', clinicId, patientId, actorUserId: access.userId!, input: parsed.data, allowManualEstimate,
    });
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
