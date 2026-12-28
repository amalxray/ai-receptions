import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prescriptionDraftSchema } from '@/lib/patients/prescriptions';
import { authorizePrescriptionAction, getPatientPrescriptions, patientInDentalClinic, savePrescriptionDraft } from '@/lib/services/patientClinicalRecords';
import { requirePatientRead } from '@/lib/services/patientTreatmentPlanAccess';

const uuid = z.string().uuid();
function fail(error: unknown) {
  const code = error instanceof Error ? error.message : 'PRESCRIPTION_REQUEST_FAILED';
  const status = code.includes('NOT_FOUND') ? 404 : code.includes('CLINICAL') || code.includes('PROVIDER') ? 403 : code.includes('LOOKUP') ? 503 : code.includes('FINALIZED') ? 409 : 400;
  return NextResponse.json({ error: code }, { status });
}
export async function GET(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  try {
    const { patientId } = await params; const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, clinicId].every((id) => uuid.safeParse(id).success)) return NextResponse.json({ error: 'INVALID_PATIENT_OR_CLINIC' }, { status: 400 });
    const denied = await requirePatientRead(request, clinicId); if (denied) return denied;
    await patientInDentalClinic(clinicId, patientId);
    return NextResponse.json({ data: await getPatientPrescriptions(clinicId, patientId) });
  } catch (error) { return fail(error); }
}
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  try {
    const { patientId } = await params; const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, clinicId].every((id) => uuid.safeParse(id).success)) return NextResponse.json({ error: 'INVALID_PATIENT_OR_CLINIC' }, { status: 400 });
    const access = await authorizePrescriptionAction(request, clinicId, 'manage_prescriptions'); if (access.response) return access.response;
    await patientInDentalClinic(clinicId, patientId);
    const parsed = prescriptionDraftSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'INVALID_PRESCRIPTION_DRAFT', details: parsed.error.flatten() }, { status: 400 });
    const result = await savePrescriptionDraft({ mode: 'create', clinicId, patientId, actorUserId: access.userId!, input: parsed.data });
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) { return fail(error); }
}
