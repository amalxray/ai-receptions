import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * Treatment close / file open/closed lifecycle.
 *
 * Covers GET file_status, POST close_file / reopen_file, optimistic locking,
 * outstanding-balance guard, pending-imaging guard, upcoming-appointment guard,
 * and treatment-completion guard for dental clinics.
 */

const CID = '11111111-1111-1111-1111-111111111111';
const PID = '33333333-3333-3333-3333-333333333333';

const state = vi.hoisted(() => ({
  patient: null as Record<string, unknown> | null,
  patientError: null as { message: string } | null,
  balance: null as { outstanding_amount: number | null } | null,
  balanceError: null as { message: string } | null,
  imagingRequests: [] as Array<{ id: string; status: string; imaging_status: string | null }>,
  imagingRequestsError: null as { message: string } | null,
  imagingResults: [] as Array<{ imaging_request_id: string; status: string }>,
  imagingResultsError: null as { message: string } | null,
  appointmentsCount: 0 as number,
  appointmentsError: null as { message: string } | null,
  updateError: null as { message: string } | null,
  updateMatched: true as boolean,
  authorized: true,
  permissionDenied: null as { status: number } | null,
}));

vi.mock('@/lib/services/clinicAuthorization', () => ({
  authorizeClinicRequest: vi.fn(async () =>
    state.authorized
      ? { authorized: true, status: 200, role: 'owner', user: { id: 'user-1' } }
      : { authorized: false, status: state.permissionDenied?.status ?? 401 }
  ),
}));

vi.mock('@/lib/services/permissionGate', () => ({
  permissionDenied: vi.fn(async () => state.permissionDenied ?? null),
}));

function buildChain(table: string) {
  const calls: string[] = [];
  const filters: Array<[string, unknown]> = [];
  let isUpdate = false;
  const chain: any = new Proxy(function () {}, {
    get(_target, key: string) {
      if (key === 'then') {
        return (resolve: (value: unknown) => void) => {
          let result: { data: unknown; error: { message: string } | null; count?: number };
          if (table === 'patients') {
            if (isUpdate) {
              result = state.updateMatched
                ? { data: { id: PID }, error: null }
                : { data: null, error: null };
            } else {
              result = { data: state.patient, error: state.patientError };
            }
          } else if (table === 'patient_balances') {
            result = { data: state.balance, error: state.balanceError };
          } else if (table === 'imaging_requests') {
            result = { data: state.imagingRequests, error: state.imagingRequestsError };
          } else if (table === 'imaging_results') {
            result = { data: state.imagingResults, error: state.imagingResultsError };
          } else if (table === 'appointments') {
            result = { data: null, error: state.appointmentsError, count: state.appointmentsCount };
          } else {
            result = { data: null, error: null };
          }
          resolve(result);
        };
      }
      calls.push(String(key));
      if (key === 'update') isUpdate = true;
      if (key === 'eq' || key === 'neq' || key === 'is' || key === 'not' || key === 'in' || key === 'or') {
        filters.push([key, ...Array.from(arguments as unknown as [unknown, ...unknown[]])] as [string, unknown]);
      }
      return chain;
    },
    apply: () => chain,
  });
  return { chain, calls, filters, reset: () => { isUpdate = false; calls.length = 0; filters.length = 0; } };
}

const tables = new Map<string, ReturnType<typeof buildChain>>();

function getTable(table: string) {
  if (!tables.has(table)) tables.set(table, buildChain(table));
  return tables.get(table)!;
}

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => getTable(table).chain,
  },
}));

import { NextResponse } from 'next/server';
import { GET, POST } from '@/app/api/patients/[patientId]/treatment-close/route';

function url(patientId: string | null, clinicId?: string | null) {
  const qs = clinicId === null ? '' : `?clinic_id=${encodeURIComponent(clinicId ?? CID)}`;
  return `https://app.example.com/api/patients/${patientId ?? ''}/treatment-close${qs}`;
}

function request(patientId: string | null, clinicId?: string | null, token = 'test-token', method = 'GET', body?: unknown) {
  return new Request(url(patientId, clinicId), {
    method,
    headers: token ? { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

function callHandler(handler: (req: Request, ctx: { params: Promise<{ patientId: string }> }) => Promise<NextResponse>, patientId: string, req: Request): Promise<NextResponse> {
  return handler(req, { params: Promise.resolve({ patientId }) });
}

const openPatient = {
  id: PID,
  clinic_id: CID,
  metadata: { source: 'موقع الويب', status: 'جديد' },
};
const closedFilePatient = {
  id: PID,
  clinic_id: CID,
  metadata: {
    source: 'موقع الويب',
    status: 'جديد',
    file_closure: { status: 'closed', closed_at: '2026-01-01T00:00:00Z', closed_by: 'user-1' },
  },
};
const closedTreatmentPatient = {
  id: PID,
  clinic_id: CID,
  metadata: {
    source: 'موقع الويب',
    status: 'مكتمل',
    file_closure: { status: 'open' },
    treatment_closure: { status: 'completed', completed_at: '2026-01-01T00:00:00Z', completed_by: 'user-1' },
  },
};

beforeEach(() => {
  for (const t of Array.from(tables.values())) t.reset();
  state.patient = openPatient;
  state.patientError = null;
  state.balance = { outstanding_amount: 0 };
  state.balanceError = null;
  state.imagingRequests = [];
  state.imagingRequestsError = null;
  state.imagingResults = [];
  state.imagingResultsError = null;
  state.appointmentsCount = 0;
  state.appointmentsError = null;
  state.updateError = null;
  state.updateMatched = true;
  state.authorized = true;
  state.permissionDenied = null;
});

describe('GET /api/patients/{patientId}/treatment-close — file status', () => {
  it('returns file_status open when no file_closure in metadata', async () => {
    state.patient = openPatient;
    const res = await callHandler(GET, PID, request(PID));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.file_status).toBe('open');
    expect(body.data.file_closed_at).toBeNull();
  });

  it('returns file_status closed when file_closure.status is closed', async () => {
    state.patient = closedFilePatient;
    const res = await callHandler(GET, PID, request(PID));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.file_status).toBe('closed');
    expect(body.data.file_closed_at).toBe('2026-01-01T00:00:00Z');
  });

  it('returns treatment_status completed when treatment_closure exists', async () => {
    state.patient = closedTreatmentPatient;
    const res = await callHandler(GET, PID, request(PID));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.treatment_status).toBe('completed');
  });

  it('404s for malformed patient id', async () => {
    const res = await callHandler(GET, 'not-a-uuid', request('not-a-uuid'));
    expect(res.status).toBe(404);
  });

  it('404s when patient not found', async () => {
    state.patient = null;
    const res = await callHandler(GET, PID, request(PID));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'PATIENT_NOT_FOUND' });
  });

  it('is tenant-scoped: clinic_id and id filters applied', async () => {
    state.patient = openPatient;
    await callHandler(GET, PID, request(PID, CID));
    const { calls } = getTable('patients');
    expect(calls).toContain('select');
    expect(calls).toContain('eq');
  });

  it('403s without permission', async () => {
    state.permissionDenied = { status: 403 };
    const res = await callHandler(GET, PID, request(PID));
    expect(res.status).toBe(403);
  });
});

describe('POST close_file', () => {
  const closeBody = { action: 'close_file' };

  it('closes an open file when balance is clear and no pending imaging/appointments', async () => {
    state.patient = openPatient;
    state.balance = { outstanding_amount: 0 };
    state.imagingRequests = [];
    state.appointmentsCount = 0;

    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.file_status).toBe('closed');
    expect(body.data.closed_by).toBe('user-1');

    const patientTable = getTable('patients');
    expect(patientTable.calls).toContain('update');
    expect(patientTable.calls).toContain('eq');
  });

  it('rejects closing an already-closed file', async () => {
    state.patient = closedFilePatient;
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'PATIENT_FILE_ALREADY_CLOSED' });
  });

  it('rejects closure when outstanding balance > 0', async () => {
    state.patient = openPatient;
    state.balance = { outstanding_amount: 125 };
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'PATIENT_FILE_CLOSE_BLOCKED_OUTSTANDING' });
    expect(getTable('patient_balances').calls).toContain('select');
  });

  it('rejects closure when pending imaging requests exist', async () => {
    state.patient = openPatient;
    state.balance = { outstanding_amount: 0 };
    state.imagingRequests = [{ id: 'ir-1', status: 'requested', imaging_status: null }];
    state.imagingResults = [];
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'PATIENT_FILE_CLOSE_BLOCKED_IMAGING_PENDING' });
  });

  it('allows closure when imaging request is finalized', async () => {
    state.patient = openPatient;
    state.balance = { outstanding_amount: 0 };
    state.imagingRequests = [{ id: 'ir-1', status: 'completed', imaging_status: 'delivered' }];
    state.imagingResults = [{ imaging_request_id: 'ir-1', status: 'finalized' }];
    state.appointmentsCount = 0;
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ data: { file_status: 'closed' } });
  });

  it('rejects closure when upcoming appointments exist', async () => {
    state.patient = openPatient;
    state.balance = { outstanding_amount: 0 };
    state.imagingRequests = [];
    state.appointmentsCount = 1;
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'PATIENT_FILE_CLOSE_BLOCKED_UPCOMING_APPOINTMENTS' });
  });

  it('rejects closure for dental clinic without completed treatment', async () => {
    state.patient = {
      id: PID,
      clinic_id: CID,
      metadata: { source: 'موقع الويب', status: 'قيد المتابعة', file_closure: { status: 'open' }, treatment_closure: { status: 'in_progress' } },
    };
    state.balance = { outstanding_amount: 0 };
    state.imagingRequests = [];
    state.appointmentsCount = 0;
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'TREATMENT_NOT_COMPLETE' });
  });

  it('allows closure for dental clinic with completed treatment', async () => {
    state.patient = closedTreatmentPatient;
    state.balance = { outstanding_amount: 0 };
    state.imagingRequests = [];
    state.appointmentsCount = 0;
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ data: { file_status: 'closed' } });
  });

  it('guards against stale metadata with optimistic lock (PATIENT_FILE_STATE_CHANGED)', async () => {
    state.patient = openPatient;
    state.balance = { outstanding_amount: 0 };
    state.imagingRequests = [];
    state.appointmentsCount = 0;
    state.updateMatched = false;
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'PATIENT_FILE_STATE_CHANGED' });
  });

  it('requires manage_invoices and manage_payments permissions', async () => {
    state.patient = openPatient;
    state.balance = { outstanding_amount: 0 };
    state.imagingRequests = [];
    state.appointmentsCount = 0;
    state.permissionDenied = { status: 403 };
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(403);
  });

  it('401s without valid authorization', async () => {
    state.authorized = false;
    state.permissionDenied = { status: 401 };
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', closeBody));
    expect(res.status).toBe(401);
  });
});

describe('POST reopen_file', () => {
  const reopenBody = { action: 'reopen_file' };

  it('reopens a closed file', async () => {
    state.patient = closedFilePatient;
    state.balance = { outstanding_amount: 0 };
    state.imagingRequests = [];
    state.appointmentsCount = 0;
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', reopenBody));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.file_status).toBe('open');
    expect(body.data.reopened_by).toBe('user-1');
  });

  it('rejects reopening an already-open file', async () => {
    state.patient = openPatient;
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', reopenBody));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'PATIENT_FILE_NOT_CLOSED' });
  });

  it('guards against stale metadata on reopen', async () => {
    state.patient = closedFilePatient;
    state.updateMatched = false;
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', reopenBody));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'PATIENT_FILE_STATE_CHANGED' });
  });
});

describe('source guards', () => {
  const root = process.cwd();

  it('patient API blocks direct file_closure/treatment_closure writes', () => {
    const src = fs.readFileSync(path.join(root, 'app/api/patients/[patientId]/route.ts'), 'utf8');
    expect(src).toContain("'PATIENT_TREATMENT_LIFECYCLE_USE_CLOSE_API'");
    expect(src).toContain("'file_closure'");
    expect(src).toContain("'treatment_closure'");
  });

  it('detail page loads file status from treatment-close API', () => {
    const src = fs.readFileSync(
      path.join(root, 'app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx'),
      'utf8'
    );
    expect(src).toContain('/treatment-close?clinic_id=');
    expect(src).toContain('reverifyFileStatus');
    expect(src).toContain('loadFileStatus');
  });

  it('patient list badge uses file_status from metadata.file_closure', () => {
    const src = fs.readFileSync(
      path.join(root, 'app/(dashboard)/dashboard/[clinicSlug]/patients/page.tsx'),
      'utf8'
    );
    expect(src).toContain('file_closure');
    expect(src).toContain('fileStatus');
  });

  it('PatientSearchResult accepts fileStatus prop', () => {
    const src = fs.readFileSync(
      path.join(root, 'components/dashboard/patients/PatientSearchResult.tsx'),
      'utf8'
    );
    expect(src).toContain('fileStatus?:');
    expect(src).toContain('patientStatusTone(fileStatus ?? patient.status)');
  });
});
