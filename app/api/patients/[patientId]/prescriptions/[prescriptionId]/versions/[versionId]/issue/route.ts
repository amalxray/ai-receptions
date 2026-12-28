import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizePrescriptionAction, issuePrescription, patientInDentalClinic, requirePrescriptionInPatientScope } from '@/lib/services/patientClinicalRecords';

const uuid = z.string().uuid();
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string; prescriptionId: string; versionId: string }> }) {
  try {
    const { patientId, prescriptionId, versionId } = await params; const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, prescriptionId, versionId, clinicId].every((id) => uuid.safeParse(id).success)) return NextResponse.json({ error: 'PRESCRIPTION_VERSION_NOT_FOUND' }, { status: 404 });
    const access = await authorizePrescriptionAction(request, clinicId, 'issue_prescriptions'); if (access.response) return access.response;
    await patientInDentalClinic(clinicId, patientId); await requirePrescriptionInPatientScope(clinicId, patientId, prescriptionId);
    await issuePrescription(clinicId, patientId, prescriptionId, versionId, access.userId!, access.providerId!);
    return NextResponse.json({ data: { version_id: versionId, status: 'issued' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'PRESCRIPTION_ISSUE_FAILED';
    return NextResponse.json({ error: code }, { status: code.includes('NOT_FOUND') ? 404 : code.includes('AUTHORIZED') || code.includes('PROVIDER') ? 403 : code.includes('ISSUED') ? 409 : 400 });
  }
}
