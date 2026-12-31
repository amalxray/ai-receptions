import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeClinicRequest } from '@/lib/services/clinicAuthorization';
import { permissionDenied } from '@/lib/services/permissionGate';
import { finalizeTreatmentSession, patientInDentalClinic, requireSessionInPatientScope, authorizeTreatmentSessionAction } from '@/lib/services/patientClinicalRecords';

const uuid = z.string().uuid();
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string; sessionId: string }> }) {
  try {
    const { patientId, sessionId } = await params;
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (![patientId, sessionId, clinicId].every((value) => uuid.safeParse(value).success)) return NextResponse.json({ error: 'TREATMENT_SESSION_NOT_FOUND' }, { status: 404 });

    // 1. Clinic membership
    const authorization = await authorizeClinicRequest(request, clinicId);
    if (!authorization.authorized) return NextResponse.json({ error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' }, { status: authorization.status });

    // 2. Finance cannot approve clinical sessions
    if (authorization.role === 'accountant') return NextResponse.json({ error: 'CLINICAL_ACTION_NOT_ALLOWED_FOR_ACCOUNTANT', code: 'CLINICAL_ACTION_NOT_ALLOWED_FOR_ACCOUNTANT' }, { status: 403 });

    // 3. Clinical approval permission
    const denied = await permissionDenied(request, clinicId, 'approve_clinical_sessions');
    if (denied) return denied;

    // 4. Patient exists in this clinic
    await patientInDentalClinic(clinicId, patientId);

    // 5. Read session to get the linked provider_id
    const session = await requireSessionInPatientScope(clinicId, patientId, sessionId);

    // 6. Verify the authenticated user has a provider record matching the session's provider_id.
    // selectedProviderId avoids rejecting users with multiple provider records — only the session's
    // linked provider must match one of the user's active clinical providers.
    const access = await authorizeTreatmentSessionAction(request, clinicId, 'approve_clinical_sessions', session.provider_id ?? undefined);
    if (access.response) return access.response;

    // 7. Finalize with the authenticated user as the actor
    await finalizeTreatmentSession(clinicId, patientId, sessionId, access.userId!);
    return NextResponse.json({ data: { session_id: sessionId, status: 'finalized' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : (error as { message?: string })?.message ?? 'TREATMENT_SESSION_FINALIZE_FAILED';
    const status = code.includes('NOT_FOUND') ? 404 : code === 'CLINICAL_PROVIDER_REQUIRED' || code === 'CLINICAL_PROVIDER_LOOKUP_FAILED' || code === 'CLINICAL_APPROVER_REQUIRED' || code === 'CLINICAL_ACTION_NOT_ALLOWED_FOR_ACCOUNTANT' || code === 'PROVIDER_LINK_AMBIGUOUS' ? 403 : code.includes('ALREADY_COMPLETED') || code.includes('DUPLICATED_IN_SESSION') || code.includes('DRAFT') ? 409 : 400;
    return NextResponse.json({ error: code }, { status });
  }
}
