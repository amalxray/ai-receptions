import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prescriptionDraftSchema } from '@/lib/patients/prescriptions';
import { authorizePrescriptionAction, patientInDentalClinic, requirePrescriptionInPatientScope, savePrescriptionDraft } from '@/lib/services/patientClinicalRecords';

const uuid = z.string().uuid();
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string; prescriptionId: string }> }) {
  try {
    const { patientId, prescriptionId } = await params; const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, prescriptionId, clinicId].every((id) => uuid.safeParse(id).success)) return NextResponse.json({ error: 'PRESCRIPTION_NOT_FOUND' }, { status: 404 });
    const access = await authorizePrescriptionAction(request, clinicId, 'manage_prescriptions'); if (access.response) return access.response;
    await patientInDentalClinic(clinicId, patientId); await requirePrescriptionInPatientScope(clinicId, patientId, prescriptionId);
    const body = await request.json().catch(() => null);
    const baseVersionId = z.string().uuid().safeParse(body?.base_version_id);
    const parsed = prescriptionDraftSchema.safeParse(body?.draft);
    if (!baseVersionId.success || !parsed.success) return NextResponse.json({ error: 'INVALID_PRESCRIPTION_AMENDMENT', details: parsed.success ? undefined : parsed.error.flatten() }, { status: 400 });
    const result = await savePrescriptionDraft({ mode: 'amend', clinicId, patientId, actorUserId: access.userId!, prescriptionId, baseVersionId: baseVersionId.data, input: parsed.data });
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'PRESCRIPTION_AMENDMENT_FAILED';
    return NextResponse.json({ error: code }, { status: code.includes('NOT_FOUND') ? 404 : code.includes('ISSUED') ? 409 : 400 });
  }
}
