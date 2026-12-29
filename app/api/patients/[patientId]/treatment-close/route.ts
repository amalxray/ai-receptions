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
        : code.includes('BALANCE') || code.includes('OUTSTANDING') ? 409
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
    const fileStatus = readFileStatus(metadata);
    return NextResponse.json({
      data: {
        file_status: fileStatus,
        file_closed_at: fileClosure?.closed_at ?? null,
        file_closed_by: fileClosure?.closed_by ?? null,
        file_reopened_at: fileClosure?.reopened_at ?? null,
        file_reopened_by: fileClosure?.reopened_by ?? null,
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

    if (parsed.data.action === 'close_file') {
      const invoiceDenied = await permissionDenied(request, clinicId, 'manage_invoices');
      if (invoiceDenied) return invoiceDenied;
      const paymentDenied = await permissionDenied(request, clinicId, 'manage_payments');
      if (paymentDenied) return paymentDenied;

      const fileClosure = metadata.file_closure as Record<string, unknown> | undefined;
      if (fileClosure?.status === 'closed') throw new Error('PATIENT_FILE_ALREADY_CLOSED');

      const outstanding = await currentOutstandingBalance(clinicId, patientId);
      if (outstanding > 0) throw new Error('PATIENT_FILE_CLOSE_BLOCKED_OUTSTANDING');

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
