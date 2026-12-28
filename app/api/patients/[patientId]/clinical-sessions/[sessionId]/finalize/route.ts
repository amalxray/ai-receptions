import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeTreatmentSessionAction, finalizeTreatmentSession, patientInDentalClinic, requireSessionInPatientScope } from '@/lib/services/patientClinicalRecords';

const uuid = z.string().uuid();
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string; sessionId: string }> }) {
  try {
    const { patientId, sessionId } = await params;
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, sessionId, clinicId].every((value) => uuid.safeParse(value).success)) return NextResponse.json({ error: 'TREATMENT_SESSION_NOT_FOUND' }, { status: 404 });
    const access = await authorizeTreatmentSessionAction(request, clinicId, 'approve_clinical_sessions'); if (access.response) return access.response;
    await patientInDentalClinic(clinicId, patientId);
    await requireSessionInPatientScope(clinicId, patientId, sessionId);
    await finalizeTreatmentSession(clinicId, patientId, sessionId, access.userId!);
    return NextResponse.json({ data: { session_id: sessionId, status: 'finalized' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'TREATMENT_SESSION_FINALIZE_FAILED';
    const status = code.includes('NOT_FOUND') ? 404 : code.includes('PROVIDER') || code.includes('CLINICAL') ? 403 : code.includes('ALREADY_COMPLETED') || code.includes('DRAFT') ? 409 : 400;
    return NextResponse.json({ error: code }, { status });
  }
}
