import { NextResponse } from 'next/server';
import { z } from 'zod';
import { attachMedicalFileToSession, authorizeTreatmentSessionAction, patientInDentalClinic } from '@/lib/services/patientClinicalRecords';

const bodySchema = z.object({ medical_file_id: z.string().uuid(), note: z.string().trim().max(2000).default('') });
const uuid = z.string().uuid();
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string; sessionId: string }> }) {
  try {
    const { patientId, sessionId } = await params;
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, sessionId, clinicId].every((value) => uuid.safeParse(value).success)) return NextResponse.json({ error: 'TREATMENT_SESSION_NOT_FOUND' }, { status: 404 });
    const access = await authorizeTreatmentSessionAction(request, clinicId, 'manage_clinical_sessions'); if (access.response) return access.response;
    await patientInDentalClinic(clinicId, patientId);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'INVALID_SESSION_ATTACHMENT', details: parsed.error.flatten() }, { status: 400 });
    await attachMedicalFileToSession(clinicId, patientId, sessionId, parsed.data.medical_file_id, access.userId!, parsed.data.note);
    return NextResponse.json({ data: { session_id: sessionId, medical_file_id: parsed.data.medical_file_id } }, { status: 201 });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'SESSION_FILE_ATTACH_FAILED';
    const status = code.includes('NOT_FOUND') ? 404 : code.includes('PROVIDER') || code.includes('CLINICAL') ? 403 : code.includes('FINALIZED') || code.includes('ALREADY_ATTACHED') ? 409 : code.includes('LOOKUP') ? 503 : 400;
    return NextResponse.json({ error: code }, { status });
  }
}
