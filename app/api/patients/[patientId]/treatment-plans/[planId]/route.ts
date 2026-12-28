import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getPatientTreatmentPlans } from '@/lib/services/patientTreatmentPlans';
import { requireDentalPatient, requirePatientRead, requirePlanInPatientScope } from '@/lib/services/patientTreatmentPlanAccess';

const uuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  { params }: { params: Promise<{ patientId: string; planId: string }> },
) {
  try {
    const { patientId, planId } = await params;
    if (!uuidSchema.safeParse(patientId).success || !uuidSchema.safeParse(planId).success) {
      return NextResponse.json({ error: 'PLAN_NOT_FOUND' }, { status: 404 });
    }
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (!uuidSchema.safeParse(clinicId).success) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
    const denied = await requirePatientRead(request, clinicId);
    if (denied) return denied;
    const patient = await requireDentalPatient(clinicId, patientId);
    if (patient.response) return patient.response;
    const plan = await requirePlanInPatientScope(clinicId, patientId, planId);
    if (plan.response) return plan.response;
    const data = await getPatientTreatmentPlans(clinicId, patientId, planId);
    if (!data.length) return NextResponse.json({ error: 'PLAN_NOT_FOUND' }, { status: 404 });
    return NextResponse.json({ data: data[0] });
  } catch {
    return NextResponse.json({ error: 'PLAN_READ_FAILED' }, { status: 500 });
  }
}
