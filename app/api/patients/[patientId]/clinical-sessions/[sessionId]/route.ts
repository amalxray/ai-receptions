import { NextResponse } from 'next/server';
import { z } from 'zod';
import { treatmentSessionDraftSchema } from '@/lib/patients/clinicalSessions';
import { authorizeTreatmentSessionAction, getPatientClinicalSessions, patientInDentalClinic, requireSessionInPatientScope, saveTreatmentSessionDraft } from '@/lib/services/patientClinicalRecords';
import { requirePatientRead } from '@/lib/services/patientTreatmentPlanAccess';

const uuid = z.string().uuid();
function failure(error: unknown) {
  const code = error instanceof Error ? error.message : 'TREATMENT_SESSION_REQUEST_FAILED';
  const status = code.includes('NOT_FOUND') ? 404 : code.includes('PROVIDER') || code.includes('CLINICAL') ? 403 : code.includes('LOOKUP_FAILED') ? 503 : code.includes('IMMUTABLE') || code.includes('FINALIZED') || code.includes('DUPLICATED_IN_SESSION') ? 409 : 400;
  return NextResponse.json({ error: code }, { status });
}

export async function GET(request: Request, { params }: { params: Promise<{ patientId: string; sessionId: string }> }) {
  try {
    const { patientId, sessionId } = await params;
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, sessionId, clinicId].every((value) => uuid.safeParse(value).success)) return NextResponse.json({ error: 'TREATMENT_SESSION_NOT_FOUND' }, { status: 404 });
    const denied = await requirePatientRead(request, clinicId); if (denied) return denied;
    await patientInDentalClinic(clinicId, patientId);
    const rows = await getPatientClinicalSessions(clinicId, patientId, sessionId);
    if (!rows[0]) return NextResponse.json({ error: 'TREATMENT_SESSION_NOT_FOUND' }, { status: 404 });
    return NextResponse.json({ data: rows[0] });
  } catch (error) { return failure(error); }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ patientId: string; sessionId: string }> }) {
  try {
    const { patientId, sessionId } = await params;
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, sessionId, clinicId].every((value) => uuid.safeParse(value).success)) return NextResponse.json({ error: 'TREATMENT_SESSION_NOT_FOUND' }, { status: 404 });
    const selectedProviderId = new URL(request.url).searchParams.get('provider_id') ?? undefined;
    const access = await authorizeTreatmentSessionAction(request, clinicId, 'manage_clinical_sessions', selectedProviderId); if (access.response) return access.response;
    await patientInDentalClinic(clinicId, patientId);
    const parsed = treatmentSessionDraftSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      if (parsed.error.issues.some((issue) => issue.message === 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION')) {
        return NextResponse.json({ error: 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION' }, { status: 409 });
      }
      return NextResponse.json({ error: 'INVALID_TREATMENT_SESSION_DRAFT', details: parsed.error.flatten() }, { status: 400 });
    }
    const id = await saveTreatmentSessionDraft({ mode: 'update', clinicId, patientId, actorUserId: access.userId!, sessionId, input: parsed.data });
    return NextResponse.json({ data: { session_id: id, status: 'draft' } });
  } catch (error) { return failure(error); }
}
