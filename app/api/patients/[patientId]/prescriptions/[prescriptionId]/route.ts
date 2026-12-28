import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getPatientPrescriptions, patientInDentalClinic, requirePrescriptionInPatientScope } from '@/lib/services/patientClinicalRecords';
import { requirePatientRead } from '@/lib/services/patientTreatmentPlanAccess';

const uuid = z.string().uuid();
export async function GET(request: Request, { params }: { params: Promise<{ patientId: string; prescriptionId: string }> }) {
  try {
    const { patientId, prescriptionId } = await params; const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, prescriptionId, clinicId].every((id) => uuid.safeParse(id).success)) return NextResponse.json({ error: 'PRESCRIPTION_NOT_FOUND' }, { status: 404 });
    const denied = await requirePatientRead(request, clinicId); if (denied) return denied;
    await patientInDentalClinic(clinicId, patientId); await requirePrescriptionInPatientScope(clinicId, patientId, prescriptionId);
    const rows = await getPatientPrescriptions(clinicId, patientId, prescriptionId);
    return NextResponse.json({ data: rows[0] });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'PRESCRIPTION_READ_FAILED';
    return NextResponse.json({ error: code }, { status: code.includes('NOT_FOUND') ? 404 : 503 });
  }
}
