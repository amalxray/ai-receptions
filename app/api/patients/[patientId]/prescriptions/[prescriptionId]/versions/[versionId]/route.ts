import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prescriptionDraftSchema } from '@/lib/patients/prescriptions';
import { authorizePrescriptionAction, patientInDentalClinic, requirePrescriptionInPatientScope, savePrescriptionDraft } from '@/lib/services/patientClinicalRecords';

const uuid = z.string().uuid();
export async function PATCH(request: Request, { params }: { params: Promise<{ patientId: string; prescriptionId: string; versionId: string }> }) {
  try {
    const { patientId, prescriptionId, versionId } = await params; const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, prescriptionId, versionId, clinicId].every((id) => uuid.safeParse(id).success)) return NextResponse.json({ error: 'PRESCRIPTION_VERSION_NOT_FOUND' }, { status: 404 });
    const access = await authorizePrescriptionAction(request, clinicId, 'manage_prescriptions'); if (access.response) return access.response;
    await patientInDentalClinic(clinicId, patientId); await requirePrescriptionInPatientScope(clinicId, patientId, prescriptionId);
    const parsed = prescriptionDraftSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'INVALID_PRESCRIPTION_DRAFT', details: parsed.error.flatten() }, { status: 400 });
    const result = await savePrescriptionDraft({ mode: 'update', clinicId, patientId, actorUserId: access.userId!, prescriptionId, baseVersionId: versionId, input: parsed.data });
    return NextResponse.json({ data: result });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'PRESCRIPTION_SAVE_FAILED';
    return NextResponse.json({ error: code }, { status: code.includes('NOT_FOUND') ? 404 : code.includes('ISSUED') ? 409 : 400 });
  }
}
