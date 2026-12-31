import { NextResponse } from 'next/server';
import { z } from 'zod';
import { treatmentSessionDraftSchema } from '@/lib/patients/clinicalSessions';
import { authorizeTreatmentSessionAction, patientInDentalClinic, requireSessionInPatientScope, saveTreatmentSessionDraft } from '@/lib/services/patientClinicalRecords';

const uuid = z.string().uuid();
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string; sessionId: string }> }) {
  try {
    const { patientId, sessionId } = await params;
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, sessionId, clinicId].every((value) => uuid.safeParse(value).success)) return NextResponse.json({ error: 'TREATMENT_SESSION_NOT_FOUND' }, { status: 404 });
    const selectedProviderId = new URL(request.url).searchParams.get('provider_id') ?? undefined;
    const access = await authorizeTreatmentSessionAction(request, clinicId, 'correct_clinical_sessions', selectedProviderId); if (access.response) return access.response;
    await patientInDentalClinic(clinicId, patientId);
    await requireSessionInPatientScope(clinicId, patientId, sessionId);
    const parsed = treatmentSessionDraftSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      if (parsed.error.issues.some((issue) => issue.message === 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION')) {
        return NextResponse.json({ error: 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION' }, { status: 409 });
      }
      return NextResponse.json({ error: 'INVALID_SESSION_CORRECTION', details: parsed.error.flatten() }, { status: 400 });
    }
    if (!parsed.data.correction_reason?.trim()) return NextResponse.json({ error: 'INVALID_SESSION_CORRECTION' }, { status: 400 });
    const id = await saveTreatmentSessionDraft({ mode: 'correction', clinicId, patientId, actorUserId: access.userId!, targetSessionId: sessionId, input: parsed.data });
    return NextResponse.json({ data: { session_id: id, corrects_session_id: sessionId, status: 'draft' } }, { status: 201 });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'TREATMENT_SESSION_CORRECTION_FAILED';
    return NextResponse.json({ error: code }, { status: code.includes('NOT_FOUND') ? 404 : code.includes('PROVIDER') || code.includes('CLINICAL') ? 403 : code.includes('FINALIZED') || code.includes('CORRECTION') || code.includes('DUPLICATED_IN_SESSION') ? 409 : 400 });
  }
}
