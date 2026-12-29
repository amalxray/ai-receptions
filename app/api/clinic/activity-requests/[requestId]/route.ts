import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { authorizeClinicRequest, roleDenied, ADMIN_ROLES } from '@/lib/services/clinicAuthorization';
import { applyWorkflowTransition, workflowErrorResponse } from '@/lib/services/workflowService';
import { issueInvoiceForImagingRequest } from '@/lib/services/imagingBilling';
import { notifyReferral } from '@/lib/notifications/referralNotifier';
import { eventForStatusTransition } from '@/lib/services/referralWorkflow';
import { logEvent } from '@/lib/server/logging';
import { clinicHasActivity } from '@/lib/services/clinicActivities';

/**
 * DHS-OPS + PHASE 1B — activity request/case admin.
 * PATCH status is now WORKFLOW-DIRECTED: every transition runs through
 * lib/services/workflowService.ts (machine validation + activity ownership +
 * atomic guarded update + immutable workflow_audit). No free-form status.
 * notes-only updates stay a plain PATCH. DELETE soft-deletes (unchanged).
 */
export const runtime = 'nodejs';

const TABLE_ALLOWLIST = ['imaging_requests', 'lab_cases'] as const;
type RequestTable = (typeof TABLE_ALLOWLIST)[number];

const updateSchema = z
  .object({
    status: z.string().min(1).max(50).optional(),
    notes: z.string().max(2000).nullable().optional(),
    reason: z.string().max(500).nullable().optional(),
  })
  .refine((v) => v.status !== undefined || v.notes !== undefined, { message: 'Nothing to update' });

// Per-table select columns: imaging_requests has patient_ref, lab_cases has
// case_ref — a shared select breaks BOTH (column does not exist on the other
// table's PostgREST query → 500).
const SELECT_COLS: Record<RequestTable, string> = {
  imaging_requests: 'id, requested_service, patient_ref, status, notes',
  lab_cases: 'id, requested_service, case_ref, status, notes',
};

export async function PATCH(req: Request, { params }: { params: { requestId: string } }) {
  try {
    const url = new URL(req.url);
    const clinicId = url.searchParams.get('clinic_id') ?? '';
    const table = url.searchParams.get('table') ?? '';
    if (!clinicId) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
    if (!TABLE_ALLOWLIST.includes(table as RequestTable)) return NextResponse.json({ error: 'Invalid table' }, { status: 400 });
    const t = table as RequestTable;

    const auth = await authorizeClinicRequest(req, clinicId);
    if (!auth.authorized) return NextResponse.json({ error: 'Unauthorized' }, { status: auth.status });
    const gate = roleDenied(auth, ADMIN_ROLES);
    if (gate) return NextResponse.json({ error: 'لا تملك صلاحية إدارة النشاط' }, { status: 403 });

    if (!(await clinicHasActivity(clinicId, t === 'imaging_requests' ? 'imaging_center' : 'dental_lab'))) {
      return NextResponse.json({ error: 'ACTIVITY_NOT_ENABLED' }, { status: 403 });
    }
    const body = await req.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'بيانات غير صحيحة', details: parsed.error.errors }, { status: 400 });

    let fromStatus: string | null = null;
    let toStatus: string | null = null;

    if (parsed.data.status !== undefined) {
      // PHASE 1B — workflow-directed transition (validate → apply → audit, atomic).
      try {
        const result = await applyWorkflowTransition({
          clinicId,
          entityType: t,
          entityId: params.requestId,
          toStatus: parsed.data.status,
          actorUserId: auth.user?.id ?? null,
          actorRole: auth.role ?? null,
          reason: parsed.data.reason ?? null,
        });
        fromStatus = result.fromStatus;
        toStatus = result.toStatus;

        // IMAGING → BILLING (root-cause fix): a COMPLETED imaging request with a
        // linked billable service issues the invoice exactly once. Accounting is
        // driven by "imaging performed", never by the appointment's existence.
        if (t === 'imaging_requests' && toStatus === 'completed') {
          await issueInvoiceForImagingRequest({ clinicId, requestId: params.requestId, actorUserId: auth.user?.id ?? null });
        }
      } catch (err) {
        const wfRes = workflowErrorResponse(err);
        if (wfRes) return wfRes;
        throw err;
      }
    }

    // notes-only / follow-up notes update (not a status change — no audit row).
    if (parsed.data.notes !== undefined) {
      const { error: notesError } = await supabaseAdmin
        .from(t)
        .update({ notes: parsed.data.notes })
        .eq('id', params.requestId)
        .eq('clinic_id', clinicId)
        .is('deleted_at', null);
      if (notesError) throw new Error(notesError.message);
    }

    const { data, error } = await supabaseAdmin
      .from(t)
      .select(SELECT_COLS[t])
      .eq('id', params.requestId)
      .eq('clinic_id', clinicId)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return NextResponse.json({ error: 'الطلب غير موجود' }, { status: 404 });

    // B20 — the ANSWER travels back to the referring clinic (bell + toast).
    // Only accepted / rejected / needs_clarification are newsworthy; the
    // center's internal production chain (scheduled → in_progress → ready) is
    // private. Fail-safe: the transition is already committed + audited.
    const answerEvent = t === 'imaging_requests' && toStatus ? eventForStatusTransition(toStatus) : null;
    if (answerEvent) {
      const { data: referral } = await supabaseAdmin
        .from('imaging_requests')
        .select('id, referring_clinic_id, patient_ref, requested_service')
        .eq('id', params.requestId)
        .maybeSingle();
      if (referral?.referring_clinic_id) {
        const { data: mine } = await supabaseAdmin.from('clinics').select('name').eq('id', clinicId).maybeSingle();
        await notifyReferral({
          recipientClinicId: referral.referring_clinic_id,
          requestId: referral.id,
          event: answerEvent,
          patientRef: referral.patient_ref,
          counterpartName: mine?.name ?? null,
          serviceName: referral.requested_service,
          note: parsed.data.reason ?? null,
        });
      }
    }

    return NextResponse.json({ data, transition: fromStatus ? { from: fromStatus, to: toStatus } : undefined });
  } catch (err) {
    logEvent('activity_requests_patch_error', { error: err instanceof Error ? err.message : String(err) }, 'error');
    return NextResponse.json(
      { error: 'حدث خطأ غير متوقع', detail: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request, { params }: { params: { requestId: string } }) {
  try {
    const url = new URL(req.url);
    const clinicId = url.searchParams.get('clinic_id') ?? '';
    const table = url.searchParams.get('table') ?? '';
    if (!clinicId) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
    if (!TABLE_ALLOWLIST.includes(table as RequestTable)) return NextResponse.json({ error: 'Invalid table' }, { status: 400 });
    const t = table as RequestTable;

    const auth = await authorizeClinicRequest(req, clinicId);
    if (!auth.authorized) return NextResponse.json({ error: 'Unauthorized' }, { status: auth.status });
    const gate = roleDenied(auth, ADMIN_ROLES);
    if (gate) return NextResponse.json({ error: 'لا تملك صلاحية إدارة النشاط' }, { status: 403 });

    if (!(await clinicHasActivity(clinicId, t === 'imaging_requests' ? 'imaging_center' : 'dental_lab'))) {
      return NextResponse.json({ error: 'ACTIVITY_NOT_ENABLED' }, { status: 403 });
    }
    const { data, error } = await supabaseAdmin
      .from(t)
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', params.requestId)
      .eq('clinic_id', clinicId)
      .is('deleted_at', null)
      .select('id, status')
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return NextResponse.json({ error: 'الطلب غير موجود' }, { status: 404 });
    logEvent('activity_requests_deleted', { clinic_id: clinicId, table, request_id: params.requestId });
    return NextResponse.json({ data: { success: true } });
  } catch (err) {
    logEvent('activity_requests_delete_error', { error: err instanceof Error ? err.message : String(err) }, 'error');
    return NextResponse.json(
      { error: 'حدث خطأ غير متوقع', detail: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
