import { NextResponse } from 'next/server';
import { z } from 'zod';
import { treatmentSessionDraftSchema } from '@/lib/patients/clinicalSessions';
import { authorizeTreatmentSessionAction, getPatientClinicalSessions, getPlanExecutionProgress, patientInDentalClinic, saveTreatmentSessionDraft } from '@/lib/services/patientClinicalRecords';
import { requirePatientRead } from '@/lib/services/patientTreatmentPlanAccess';

const uuid = z.string().uuid();
function fail(error: unknown) {
  const code = error instanceof Error ? error.message : 'TREATMENT_SESSION_REQUEST_FAILED';
  const status = code.includes('NOT_FOUND') ? 404 : code.includes('PERMISSION') || code.includes('PROVIDER') ? 403
    : code.includes('IMMUTABLE') || code.includes('ALREADY_COMPLETED') || code.includes('DUPLICATED_IN_SESSION') || code.includes('TARGET_NOT_FINALIZED') ? 409
      : code.includes('LOOKUP_FAILED') ? 503 : 400;
  return NextResponse.json({ error: code }, { status });
}

export async function GET(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  try {
    const { patientId } = await params;
    if (!uuid.safeParse(patientId).success) return NextResponse.json({ error: 'PATIENT_NOT_FOUND' }, { status: 404 });
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (!uuid.safeParse(clinicId).success) return NextResponse.json({ error: 'INVALID_CLINIC_ID' }, { status: 400 });
    const denied = await requirePatientRead(request, clinicId);
    if (denied) return denied;
    await patientInDentalClinic(clinicId, patientId);
    const [sessions, executionProgress] = await Promise.all([getPatientClinicalSessions(clinicId, patientId), getPlanExecutionProgress(clinicId, patientId)]);
    return NextResponse.json({ data: sessions, execution_progress: executionProgress });
  } catch (error) { return fail(error); }
}

export async function POST(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  try {
    const { patientId } = await params;
    if (!uuid.safeParse(patientId).success) return NextResponse.json({ error: 'PATIENT_NOT_FOUND' }, { status: 404 });
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (!uuid.safeParse(clinicId).success) return NextResponse.json({ error: 'INVALID_CLINIC_ID' }, { status: 400 });
    const selectedProviderId = new URL(request.url).searchParams.get('provider_id') ?? undefined;
    const access = await authorizeTreatmentSessionAction(request, clinicId, 'manage_clinical_sessions', selectedProviderId);
    if (access.response) return access.response;
    await patientInDentalClinic(clinicId, patientId);
    const parsed = treatmentSessionDraftSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      if (parsed.error.issues.some((issue) => issue.message === 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION')) {
        return NextResponse.json({ error: 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION' }, { status: 409 });
      }
      return NextResponse.json({ error: 'INVALID_TREATMENT_SESSION_DRAFT', details: parsed.error.flatten() }, { status: 400 });
    }
    const sessionId = await saveTreatmentSessionDraft({ mode: 'create', clinicId, patientId, actorUserId: access.userId!, input: parsed.data });
    return NextResponse.json({ data: { session_id: sessionId, status: 'draft' } }, { status: 201 });
  } catch (error) { return fail(error); }
}
