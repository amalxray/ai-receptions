import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { authorizeClinicRequest } from '@/lib/services/clinicAuthorization';
import { permissionDenied } from '@/lib/services/permissionGate';
import { authorizeTreatmentSessionAction } from '@/lib/services/patientClinicalRecords';
import { serializePatientMetadata } from '@/components/dashboard/patients/smartProfile';
import { getClinicEnabledActivities } from '@/lib/services/clinicActivities';
import { patientFileClosureBlocker, requiresClinicalTreatmentCompletion } from '@/lib/services/patientLifecyclePolicy';

const uuidSchema = z.string().uuid();
const exceptionSchema = z.object({
  plan_item_id: z.string().uuid(),
  reason: z.string().trim().min(3).max(2000),
});
const bodySchema = z.object({
  action: z.enum(['complete_treatment', 'close_file', 'reopen_file']),
  exceptions: z.array(exceptionSchema).max(200).default([]),
});

function failure(error: unknown) {
  const code = error instanceof Error ? error.message : 'TREATMENT_CLOSE_FAILED';
  const status = code.includes('NOT_FOUND') ? 404
      : code.includes('PERMISSION') || code.includes('CLINICAL_PROVIDER') || code.includes('ACTIVITY_NOT_ENABLED') ? 403
        : code.includes('NOT_COMPLETE') || code.includes('OUTSTANDING') || code.includes('ALREADY') || code.includes('INCOMPLETE') || code.includes('UPCOMING_APPOINTMENTS') ? 409
        : code.includes('LOOKUP') ? 503 : 400;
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

async function requireOpenFileForWrite(clinicId: string, patientId: string) {
  const { data, error } = await supabaseAdmin
    .from('patients')
    .select('metadata')
    .eq('clinic_id', clinicId)
    .eq('id', patientId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new Error('PATIENT_LOOKUP_FAILED');
  const metadata = (data?.metadata && typeof data.metadata === 'object' ? data.metadata : {}) as Record<string, unknown>;
  const fileClosure = metadata.file_closure as Record<string, unknown> | undefined;
  if (fileClosure?.status === 'closed') throw new Error('PATIENT_FILE_ALREADY_CLOSED');
  return metadata;
}

async function requireClosedFileForReopen(clinicId: string, patientId: string) {
  const { data, error } = await supabaseAdmin
    .from('patients')
    .select('metadata')
    .eq('clinic_id', clinicId)
    .eq('id', patientId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new Error('PATIENT_LOOKUP_FAILED');
  const metadata = (data?.metadata && typeof data.metadata === 'object' ? data.metadata : {}) as Record<string, unknown>;
  const fileClosure = metadata.file_closure as Record<string, unknown> | undefined;
  if (fileClosure?.status !== 'closed') throw new Error('PATIENT_FILE_NOT_CLOSED');
  return metadata;
}

async function updateLifecycleMetadata(
  clinicId: string,
  patientId: string,
  expectedMetadata: unknown,
  nextMetadata: Record<string, unknown>,
) {
  let query = supabaseAdmin
    .from('patients')
    .update({ metadata: serializePatientMetadata(nextMetadata) })
    .eq('clinic_id', clinicId)
    .eq('id', patientId);
  query = expectedMetadata === null || expectedMetadata === undefined
    ? query.is('metadata', null)
    : query.eq('metadata', JSON.stringify(expectedMetadata));
  const { data, error } = await query
    .select('id')
    .maybeSingle();
  if (error) throw new Error('PATIENT_LIFECYCLE_UPDATE_FAILED');
  if (!data) throw new Error('PATIENT_LIFECYCLE_STATE_CHANGED');
}

async function clinicalCompletion(clinicId: string, patientId: string) {
  const { data: plans, error: planError } = await supabaseAdmin
    .from('patient_treatment_plans')
    .select('id,current_approved_version_id')
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId);
  if (planError) throw new Error('PLAN_LOOKUP_FAILED');

  const approvedIds = (plans ?? [])
    .map((plan: { current_approved_version_id: string | null }) => plan.current_approved_version_id)
    .filter((id): id is string => Boolean(id));
  if (!approvedIds.length) throw new Error('NO_APPROVED_TREATMENT_PLAN');

  const { data: items, error: itemError } = await supabaseAdmin
    .from('patient_treatment_plan_items')
    .select('id,version_id,status,clinical_note')
    .eq('clinic_id', clinicId)
    .in('version_id', approvedIds);
  if (itemError) throw new Error('PLAN_ITEM_LOOKUP_FAILED');
  if (!items?.length) throw new Error('NO_APPROVED_TREATMENT_ITEMS');

  const { data: progress, error: progressError } = await supabaseAdmin
    .from('patient_treatment_plan_execution_progress')
    .select('plan_item_id,execution_status')
    .eq('clinic_id', clinicId)
    .in('plan_item_id', items.map((item: { id: string }) => item.id));
  if (progressError) throw new Error('PLAN_PROGRESS_LOOKUP_FAILED');

  const progressByItem = new Map(
    (progress ?? []).map((row: { plan_item_id: string; execution_status: string }) => [row.plan_item_id, row.execution_status]),
  );
  const pending = items.filter((item: { id: string; status: string }) => {
    const status = progressByItem.get(item.id);
    return item.status !== 'deferred' && item.status !== 'cancelled' && status !== 'completed';
  });
  return { pending, items, progressByItem };
}

async function currentBalance(clinicId: string, patientId: string) {
  const { data, error } = await supabaseAdmin
    .from('patient_balances')
    .select('outstanding_amount')
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
    .maybeSingle();
  if (error) throw new Error('PATIENT_BALANCE_LOOKUP_FAILED');
  return Number(data?.outstanding_amount ?? 0);
}

async function currentBillingState(clinicId: string, patientId: string) {
  const [balanceResult, invoiceResult] = await Promise.all([
    supabaseAdmin
      .from('patient_balances')
      .select('outstanding_amount')
      .eq('clinic_id', clinicId)
      .eq('patient_id', patientId)
      .maybeSingle(),
    supabaseAdmin
      .from('clinic_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('clinic_id', clinicId)
      .eq('patient_id', patientId)
      .neq('status', 'voided'),
  ]);
  if (balanceResult.error) throw new Error('PATIENT_BALANCE_LOOKUP_FAILED');
  if (invoiceResult.error) throw new Error('INVOICE_REVIEW_LOOKUP_FAILED');
  return {
    balanceMissing: !balanceResult.data,
    outstanding: Number(balanceResult.data?.outstanding_amount ?? 0),
    invoiceCount: invoiceResult.count ?? 0,
  };
}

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
  const results = requestIds.length
    ? await supabaseAdmin.from('imaging_results').select('imaging_request_id,status')
        .eq('imaging_center_id', clinicId).in('imaging_request_id', requestIds).is('deleted_at', null)
    : { data: [], error: null };
  if (results.error) throw new Error('IMAGING_RESULT_LOOKUP_FAILED');
  const finalized = new Set((results.data ?? [])
    .filter((result: { status: string }) => result.status === 'finalized')
    .map((result: { imaging_request_id: string }) => result.imaging_request_id));
  const pending = activeRequests.filter((request: { id: string; status: string }) =>
    !['completed', 'delivered'].includes(String(request.status)) || !finalized.has(request.id)
  );
  return pending;
}

async function upcomingAppointmentCount(clinicId: string, patientId: string) {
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
    const enabledActivities = await getClinicEnabledActivities(clinicId);
    const metadata = (patient.metadata && typeof patient.metadata === 'object' ? patient.metadata : {}) as Record<string, unknown>;
    const requiresTreatment = requiresClinicalTreatmentCompletion(enabledActivities);
    const requiresImaging = enabledActivities.includes('imaging_center');
    const completion = requiresTreatment ? await clinicalCompletion(clinicId, patientId).catch((error: Error) => {
      if (error.message === 'NO_APPROVED_TREATMENT_PLAN' || error.message === 'NO_APPROVED_TREATMENT_ITEMS') return null;
      throw error;
    }) : null;
    const exceptions = Array.isArray((metadata.treatment_closure as Record<string, unknown> | undefined)?.exceptions)
      ? ((metadata.treatment_closure as Record<string, unknown>).exceptions as Array<{ plan_item_id: string; reason: string }>)
      : [];
    const exceptionIds = new Set(exceptions.map((entry) => entry.plan_item_id));
    const pending = completion?.pending.filter((item: { id: string }) => !exceptionIds.has(item.id)) ?? [];
    const exceptionCandidates = completion?.items.filter((item: { id: string; status: string }) =>
      item.status === 'deferred' || item.status === 'cancelled'
    ) ?? [];
    const pendingItems = [...pending, ...exceptionCandidates];
    const billing = await currentBillingState(clinicId, patientId);
    const pendingImaging = requiresImaging ? await imagingCompletion(clinicId, patientId) : [];
    const upcomingCount = requiresImaging ? await upcomingAppointmentCount(clinicId, patientId) : 0;
    const balance = billing.outstanding;
    if (billing.balanceMissing) throw new Error('PATIENT_BALANCE_REVIEW_REQUIRED');
    const treatmentClosure = metadata.treatment_closure as Record<string, unknown> | undefined;
    const fileClosure = metadata.file_closure as Record<string, unknown> | undefined;
    return NextResponse.json({
      data: {
        treatment_status: !requiresTreatment || treatmentClosure?.status === 'completed' ? 'completed' : 'active',
        requires_treatment_completion: requiresTreatment,
        imaging_workflow_active: requiresImaging,
        treatment_completed_at: treatmentClosure?.completed_at ?? null,
        treatment_completed_by: treatmentClosure?.completed_by ?? null,
        file_status: fileClosure?.status === 'closed' ? 'closed' : 'open',
        file_closed_at: fileClosure?.closed_at ?? null,
        file_closed_by: fileClosure?.closed_by ?? null,
        outstanding_balance: balance,
        invoice_count: billing.invoiceCount,
        balance_missing: billing.balanceMissing,
        pending_item_count: pending.length,
        pending_items: pendingItems,
        pending_imaging_count: pendingImaging.length,
        upcoming_appointment_count: upcomingCount,
        exceptions,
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
    const enabledActivities = await getClinicEnabledActivities(clinicId);
    const requiresTreatment = requiresClinicalTreatmentCompletion(enabledActivities);
    const requiresImaging = enabledActivities.includes('imaging_center');
    const metadata = (patient.metadata && typeof patient.metadata === 'object' ? patient.metadata : {}) as Record<string, unknown>;
    const now = new Date().toISOString();
    const actorUserId = authorization.user?.id ?? null;

    if (parsed.data.action === 'complete_treatment') {
      if (!requiresTreatment) throw new Error('CLINICAL_ACTIVITY_NOT_ENABLED');
      const access = await authorizeTreatmentSessionAction(request, clinicId, 'approve_clinical_sessions');
      if (access.response) return access.response;
      const completion = await clinicalCompletion(clinicId, patientId);
      const exceptionIds = new Set(parsed.data.exceptions.map((entry) => entry.plan_item_id));
      const invalidException = parsed.data.exceptions.find((entry) =>
        !completion.items.some((item: { id: string; status: string }) =>
          item.id === entry.plan_item_id && (item.status === 'deferred' || item.status === 'cancelled')
        )
      );
      if (invalidException) throw new Error('TREATMENT_EXCEPTION_ITEM_NOT_FOUND');
      const pending = completion.pending.filter((item: { id: string }) => !exceptionIds.has(item.id));
      if (pending.length) throw new Error('TREATMENT_NOT_COMPLETE');

      const exceptions = parsed.data.exceptions.map((entry) => ({
        plan_item_id: entry.plan_item_id,
        reason: entry.reason,
        recorded_by: actorUserId,
        recorded_at: now,
      }));
      await requireOpenFileForWrite(clinicId, patientId);
      const latest = await requirePatient(clinicId, patientId);
      const latestMetadata = (latest.metadata && typeof latest.metadata === 'object' ? latest.metadata : {}) as Record<string, unknown>;
      const nextMetadata = {
        ...latestMetadata,
        treatment_closure: {
          status: 'completed',
          completed_at: now,
          completed_by: actorUserId,
          exceptions,
        },
      };
      await updateLifecycleMetadata(clinicId, patientId, metadata, nextMetadata)
        .catch((error: Error) => {
          throw new Error(error.message === 'PATIENT_LIFECYCLE_STATE_CHANGED' ? 'TREATMENT_CLOSURE_STATE_CHANGED' : 'TREATMENT_CLOSURE_SAVE_FAILED');
        });
      return NextResponse.json({ data: { treatment_status: 'completed', completed_at: now } });
    }

    if (parsed.data.action === 'close_file') {
      const invoiceDenied = await permissionDenied(request, clinicId, 'manage_invoices');
      if (invoiceDenied) return invoiceDenied;
      const paymentDenied = await permissionDenied(request, clinicId, 'manage_payments');
      if (paymentDenied) return paymentDenied;
      const billing = await currentBillingState(clinicId, patientId);
      const treatmentClosure = metadata.treatment_closure as Record<string, unknown> | undefined;
      const pendingImaging = requiresImaging ? await imagingCompletion(clinicId, patientId) : [];
      const upcomingCount = requiresImaging ? await upcomingAppointmentCount(clinicId, patientId) : 0;
      const blocker = patientFileClosureBlocker({
        enabledActivities,
        treatmentCompleted: treatmentClosure?.status === 'completed',
        balanceMissing: billing.balanceMissing,
        outstandingBalance: billing.outstanding,
        invoiceCount: billing.invoiceCount,
        pendingImagingCount: pendingImaging.length,
        upcomingAppointmentCount: upcomingCount,
      });
      if (blocker) throw new Error(blocker);
      const latestMetadata = await requireOpenFileForWrite(clinicId, patientId);
      const nextMetadata = {
        ...latestMetadata,
        file_closure: {
          status: 'closed',
          closed_at: now,
          closed_by: actorUserId,
        },
      };
      await updateLifecycleMetadata(clinicId, patientId, latestMetadata, nextMetadata)
        .catch((error: Error) => {
          throw new Error(error.message === 'PATIENT_LIFECYCLE_STATE_CHANGED' ? 'PATIENT_FILE_ALREADY_CLOSED' : 'PATIENT_FILE_CLOSE_SAVE_FAILED');
        });
      return NextResponse.json({ data: { file_status: 'closed', closed_at: now, closed_by: actorUserId } });
    }

    const treatmentClosure = metadata.treatment_closure as Record<string, unknown> | undefined;
    if (requiresTreatment && treatmentClosure?.status !== 'completed') throw new Error('TREATMENT_NOT_COMPLETE');

    const invoiceDenied = await permissionDenied(request, clinicId, 'manage_invoices');
    if (invoiceDenied) return invoiceDenied;
    const paymentDenied = await permissionDenied(request, clinicId, 'manage_payments');
    if (paymentDenied) return paymentDenied;
    const latestMetadata = await requireClosedFileForReopen(clinicId, patientId);
    const nextMetadata = {
      ...latestMetadata,
      file_closure: {
        status: 'open',
        reopened_at: now,
        reopened_by: actorUserId,
      },
    };
    await updateLifecycleMetadata(clinicId, patientId, latestMetadata, nextMetadata)
      .catch((error: Error) => {
        throw new Error(error.message === 'PATIENT_LIFECYCLE_STATE_CHANGED' ? 'PATIENT_FILE_STATE_CHANGED' : 'PATIENT_FILE_REOPEN_SAVE_FAILED');
      });
    return NextResponse.json({ data: { file_status: 'open', reopened_at: now } });
  } catch (error) {
    return failure(error);
  }
}
