import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prescriptionDiscontinuationSchema } from '@/lib/patients/prescriptions';
import { authorizePrescriptionAction, discontinuePrescription, patientInDentalClinic, requirePrescriptionInPatientScope } from '@/lib/services/patientClinicalRecords';

const uuid = z.string().uuid();
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string; prescriptionId: string }> }) {
  try {
    const { patientId, prescriptionId } = await params; const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, prescriptionId, clinicId].every((id) => uuid.safeParse(id).success)) return NextResponse.json({ error: 'PRESCRIPTION_NOT_FOUND' }, { status: 404 });
    const access = await authorizePrescriptionAction(request, clinicId, 'discontinue_prescriptions'); if (access.response) return access.response;
    await patientInDentalClinic(clinicId, patientId); await requirePrescriptionInPatientScope(clinicId, patientId, prescriptionId);
    const parsed = prescriptionDiscontinuationSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'INVALID_PRESCRIPTION_DISCONTINUATION', details: parsed.error.flatten() }, { status: 400 });
    await discontinuePrescription(clinicId, patientId, prescriptionId, parsed.data.version_id, parsed.data.item_id ?? null, access.userId!, access.providerId!, parsed.data.reason);
    return NextResponse.json({ data: { prescription_id: prescriptionId, version_id: parsed.data.version_id, item_id: parsed.data.item_id ?? null, status: 'discontinued' } }, { status: 201 });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'PRESCRIPTION_DISCONTINUE_FAILED';
    return NextResponse.json({ error: code }, { status: code.includes('NOT_FOUND') ? 404 : code.includes('PROVIDER') || code.includes('CLINICAL') ? 403 : code.includes('ISSUED') ? 409 : 400 });
  }
}
