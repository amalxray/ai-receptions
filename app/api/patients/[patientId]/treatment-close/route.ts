import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { authorizeClinicRequest } from '@/lib/services/clinicAuthorization';
import { permissionDenied } from '@/lib/services/permissionGate';

const uuidSchema = z.string().uuid();
const bodySchema = z.object({
  action: z.enum(['close_file', 'reopen_file']),
});

function failure(error: unknown) {
  const code = error instanceof Error ? error.message : 'TREATMENT_CLOSE_FAILED';
  const status = code.includes('NOT_FOUND') ? 404
    : code.includes('PERMISSION') ? 403
      : code.includes('ALREADY') || code.includes('NOT_CLOSED') || code.includes('STATE_CHANGED') ? 409
        : code.includes('BALANCE') || code.includes('OUTSTANDING') || code.includes('IMAGING') || code.includes('APPOINTMENT') || code.includes('TREATMENT') ? 409
          : 400;
  return NextResponse.json({ error: code }, { status });
}

async function requirePatient(clinicId: string, patientId: string) {
  const { data, error } = await supabaseAdmin
    .from('patients')
    .select('id,metadata')
    .eq('clinic_id', clinicId)
    .eq('id', patientId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new Error('PATIENT_LOOKUP_FAILED');
  if (!data) throw new Error('PATIENT_NOT_FOUND');
  return data as { id: string; metadata: unknown };
}

function readFileStatus(metadata: unknown): 'open' | 'closed' {
  const source = typeof metadata === 'object' && metadata !== null ? (metadata as Record<string, unknown>) : {};
  const fileClosure = source.file_closure as Record<string, unknown> | undefined;
  return fileClosure?.status === 'closed' ? 'closed' : 'open';
}

function readTreatmentStatus(metadata: unknown): string | null {
  const source = typeof metadata === 'object' && metadata !== null ? (metadata as Record<string, unknown>) : {};
  const treatmentClosure = source.treatment_closure as Record<string, unknown> | undefined;
  return (treatmentClosure?.status as string | null) ?? null;
}

async function currentOutstandingBalance(clinicId: string, patientId: string): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from('patient_balances')
    .select('outstanding_amount')
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
    .maybeSingle();
  if (error) throw new Error('PATIENT_BALANCE_LOOKUP_FAILED');
  return Number(data?.outstanding_amount ?? 0);
}

/**
 * imagingCompletion — مكافئ المنطق من PR #572.
 * يعيد قائمة طلبات التصوير المعلقة لهذا المريض في هذه العيادة.
 * طلب معلق إذا لم يكن ملغى/مرفوض، ولم يكن مكتمل/مسلم، أو لم تكن نتيجته最終ية.
 */
async function imagingCompletion(clinicId: string, patientId: string) {
  const { data: requests, error } = await supabaseAdmin
    .from('imaging_requests')
    .select('id,status,imaging_status')
    .eq('clinic_id', clinicId)
    .or(`patient_id.eq.${patientId},patient_id_center.eq.${patientId}`)
    .is('deleted_at', null);
  if (error) throw new Error('IMAGING_REQUEST_LOOKUP_FAILED');
  const activeRequests = (requests ?? []).filter((request: { status: string; imaging_status: string | null }) =>
    !['cancelled', 'rejected'].includes(String(request.status))
    && !['cancelled', 'no_show'].includes(String(request.imaging_status ?? ''))
  );
  const requestIds = activeRequests.map((request: { id: string }) => request.id);
  let results: { imaging_request_id: string; status: string }[] = [];
  if (requestIds.length) {
    const { data: resultsData, error: resultsError } = await supabaseAdmin
      .from('imaging_results')
      .select('imaging_request_id,status')
      .eq('imaging_center_id', clinicId)
      .in('imaging_request_id', requestIds)
      .is('deleted_at', null);
    if (resultsError) throw new Error('IMAGING_RESULT_LOOKUP_FAILED');
    results = resultsData ?? [];
  }
  const finalized = new Set(results
    .filter((result: { status: string }) => result.status === 'finalized')
    .map((result: { imaging_request_id: string }) => result.imaging_request_id));
  const pending = activeRequests.filter((request: { id: string; status: string }) =>
    !['completed', 'delivered'].includes(String(request.status)) || !finalized.has(request.id)
  );
  return pending;
}

/**
 * upcomingAppointmentCount — مكافئ المنطق من PR #572.
 * عدد المواعيد القادمة غير الملغاة/المكتملة/لا يحضر.
 */
async function upcomingAppointmentCount(clinicId: string, patientId: string): Promise<number> {
  const now = new Date();
  const { count, error } = await supabaseAdmin.from('appointments')
    .select('id', { count: 'exact', head: true })
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
    .or(`scheduled_at.gte.${now.toISOString()},and(scheduled_at.is.null,appointment_date.gte.${now.toISOString().slice(0, 10)})`)
    .not('status', 'in', '(cancelled,completed,no_show)');
  if (error) throw new Error('UPCOMING_APPOINTMENT_LOOKUP_FAILED');
  return count ?? 0;
}

async function updateFileClosure(
  clinicId: string,
  patientId: string,
  expectedMetadata: unknown,
  nextMetadata: Record<string, unknown>,
) {
  let query = supabaseAdmin
    .from('patients')
    .update({ metadata: nextMetadata })
    .eq('clinic_id', clinicId)
    .eq('id', patientId);
  query = expectedMetadata === null || expectedMetadata === undefined
    ? query.is('metadata', null)
    : query.eq('metadata', JSON.stringify(expectedMetadata));
  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw new Error('PATIENT_FILE_SAVE_FAILED');
  if (!data) throw new Error('PATIENT_FILE_STATE_CHANGED');
}

export async function GET(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  try {
    const { patientId } = await params;
    const clinicId = new URL(request.url).searchParams.get('clinic_id') ?? '';
    if (!uuidSchema.safeParse(patientId).success || !uuidSchema.safeParse(clinicId).success) {
      return NextResponse.json({ error: 'PATIENT_NOT_FOUND' }, { status: 404 });
    }
    const denied = await permissionDenied(request, clinicId, 'view_patients');
    if (denied) return denied;
    const patient = await requirePatient(clinicId, patientId);
    const metadata = (patient.metadata && typeof patient.metadata === 'object' ? patient.metadata : {}) as Record<string, unknown>;
    const fileClosure = metadata.file_closure as Record<string, unknown> | undefined;
    const treatmentClosure = metadata.treatment_closure as Record<string, unknown> | undefined;
    const fileStatus = readFileStatus(metadata);
    return NextResponse.json({
      data: {
        file_status: fileStatus,
        file_closed_at: fileClosure?.closed_at ?? null,
        file_closed_by: fileClosure?.closed_by ?? null,
        file_reopened_at: fileClosure?.reopened_at ?? null,
        file_reopened_by: fileClosure?.reopened_by ?? null,
        treatment_status: readTreatmentStatus(metadata),
        treatment_completed_at: treatmentClosure?.completed_at ?? null,
      },
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  try {
    const { patientId } = await params;
    if (!uuidSchema.safeParse(patientId).success) return NextResponse.json({ error: 'PATIENT_NOT_FOUND' }, { status: 404 });
    const url = new URL(request.url);
    const clinicId = url.searchParams.get('clinic_id') ?? '';
    if (!uuidSchema.safeParse(clinicId).success) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'INVALID_TREATMENT_CLOSE_REQUEST' }, { status: 400 });

    const authorization = await authorizeClinicRequest(request, clinicId);
    if (!authorization.authorized) return NextResponse.json({ error: 'Forbidden' }, { status: authorization.status });

    const patient = await requirePatient(clinicId, patientId);
    const metadata = (patient.metadata && typeof patient.metadata === 'object' ? patient.metadata : {}) as Record<string, unknown>;
    const now = new Date().toISOString();
    const actorUserId = authorization.user?.id ?? null;
    const treatmentClosure = metadata.treatment_closure as Record<string, unknown> | undefined;

    if (parsed.data.action === 'close_file') {
      const invoiceDenied = await permissionDenied(request, clinicId, 'manage_invoices');
      if (invoiceDenied) return invoiceDenied;
      const paymentDenied = await permissionDenied(request, clinicId, 'manage_payments');
      if (paymentDenied) return paymentDenied;

      const fileClosure = metadata.file_closure as Record<string, unknown> | undefined;
      if (fileClosure?.status === 'closed') throw new Error('PATIENT_FILE_ALREADY_CLOSED');

      // العيادات العلاجية: يشترط اكتمال الإغلاق السريري قبل إغلاق الملف.
      // يُطبَّق فقط عندما يكون treatment_closure موجوداً في metadata (أي العيادة تُtrack العلاج).
      // مراكز التصوير التي لا تُset treatment_closure لا تخضع لهذا الشرط.
      const treatmentClosure = metadata.treatment_closure as Record<string, unknown> | undefined;
      if (treatmentClosure && treatmentClosure.status !== 'completed') throw new Error('TREATMENT_NOT_COMPLETE');

      const outstanding = await currentOutstandingBalance(clinicId, patientId);
      if (outstanding > 0) throw new Error('PATIENT_FILE_CLOSE_BLOCKED_OUTSTANDING');

      // مركز التصوير: لا توجد طلبات تصوير معلقة ولا مواعيد قادمة.
      const pendingImaging = await imagingCompletion(clinicId, patientId);
      if (pendingImaging.length > 0) throw new Error('PATIENT_FILE_CLOSE_BLOCKED_IMAGING_PENDING');

      const upcomingCount = await upcomingAppointmentCount(clinicId, patientId);
      if (upcomingCount > 0) throw new Error('PATIENT_FILE_CLOSE_BLOCKED_UPCOMING_APPOINTMENTS');

      const nextMetadata = {
        ...metadata,
        file_closure: {
          status: 'closed',
          closed_at: now,
          closed_by: actorUserId,
        },
      };
      await updateFileClosure(clinicId, patientId, metadata, nextMetadata);
      return NextResponse.json({ data: { file_status: 'closed', closed_at: now, closed_by: actorUserId } });
    }

    // reopen_file
    const invoiceDenied = await permissionDenied(request, clinicId, 'manage_invoices');
    if (invoiceDenied) return invoiceDenied;
    const paymentDenied = await permissionDenied(request, clinicId, 'manage_payments');
    if (paymentDenied) return paymentDenied;

    const fileClosureReopen = metadata.file_closure as Record<string, unknown> | undefined;
    if (fileClosureReopen?.status !== 'closed') throw new Error('PATIENT_FILE_NOT_CLOSED');

    const nextMetadataReopen = {
      ...metadata,
      file_closure: {
        status: 'open',
        reopened_at: now,
        reopened_by: actorUserId,
      },
    };
    await updateFileClosure(clinicId, patientId, metadata, nextMetadataReopen);
    return NextResponse.json({ data: { file_status: 'open', reopened_at: now, reopened_by: actorUserId } });
  } catch (error) {
    return failure(error);
  }
}
