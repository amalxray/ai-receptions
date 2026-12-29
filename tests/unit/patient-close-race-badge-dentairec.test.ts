import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Dentairec fixes on top of main (PR #572):
 * - Reverify file status before POST (race condition guard)
 * - fileStatus badge from metadata.file_closure in patient list
 * - Close/reopen cycle respects imaging + treatment conditions
 */

const CID = '11111111-1111-1111-1111-111111111111';
const PID = '33333333-3333-3333-3333-333333333333';

const state = vi.hoisted(() => ({
  patient: null as Record<string, unknown> | null,
  balance: { outstanding_amount: 0 },
  imagingRequests: [] as Array<{ id: string; status: string; imaging_status: string | null }>,
  imagingResults: [] as Array<{ imaging_request_id: string; status: string }>,
  appointmentsCount: 0,
  updateMatched: true,
  authorized: true,
  enabledActivities: ['imaging_center'] as string[],
}));

vi.mock('@/lib/services/clinicAuthorization', () => ({
  authorizeClinicRequest: vi.fn(async () =>
    state.authorized
      ? { authorized: true, status: 200, role: 'owner', user: { id: 'user-1' } }
      : { authorized: false, status: 401 }
  ),
}));

vi.mock('@/lib/services/permissionGate', () => ({
  permissionDenied: vi.fn(async () => null),
}));

vi.mock('@/lib/services/clinicActivities', () => ({
  getClinicEnabledActivities: vi.fn(async () => state.enabledActivities),
}));

vi.mock('@/lib/services/patientLifecyclePolicy', () => ({
  requiresClinicalTreatmentCompletion: vi.fn(() => false),
  patientFileClosureBlocker: vi.fn((opts: any) => {
    if (opts.balanceMissing || opts.outstandingBalance > 0) return 'PATIENT_FILE_CLOSE_BLOCKED_OUTSTANDING';
    if (opts.pendingImagingCount > 0) return 'IMAGING_NOT_COMPLETE';
    if (opts.upcomingAppointmentCount > 0) return 'PATIENT_FILE_CLOSE_BLOCKED_UPCOMING_APPOINTMENTS';
    if (!opts.treatmentCompleted) return 'TREATMENT_NOT_COMPLETE';
    return null;
  }),
}));

const tables = new Map<string, any>();
function getTable(table: string) {
  if (!tables.has(table)) {
    let calls: string[] = [];
    let isUpdate = false;
    let matched = true;
    const chain = new Proxy(function () {}, {
      get(_target, key: string) {
        if (key === 'then') {
          return (resolve: (value: unknown) => void) => {
            let result: any = { data: null, error: null };
            if (table === 'patients') {
              if (isUpdate) {
                result = matched ? { data: { id: PID }, error: null } : { data: null, error: null };
              } else {
                result = { data: state.patient, error: null };
              }
            } else if (table === 'patient_balances') {
              result = { data: state.balance, error: null };
            } else if (table === 'imaging_requests') {
              result = { data: state.imagingRequests, error: null };
            } else if (table === 'imaging_results') {
              result = { data: state.imagingResults, error: null };
            } else if (table === 'appointments') {
              result = { data: null, error: null, count: state.appointmentsCount };
            }
            resolve(result);
          };
        }
        calls.push(String(key));
        if (key === 'update') isUpdate = true;
        return chain;
      },
      apply: () => chain,
    });
    tables.set(table, { chain, calls, reset: () => { calls = []; isUpdate = false; matched = true; } });
  }
  return tables.get(table)!;
}

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => getTable(table).chain,
  },
}));

import { NextResponse } from 'next/server';
import { GET, POST } from '@/app/api/patients/[patientId]/treatment-close/route';

function request(patientId: string, clinicId?: string, token = 'test-token', method = 'GET', body?: unknown) {
  const qs = clinicId ? `?clinic_id=${encodeURIComponent(clinicId)}` : '';
  return new Request(`https://app.example.com/api/patients/${patientId}/treatment-close${qs}`, {
    method,
    headers: token ? { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

function callHandler(handler: (req: Request, ctx: { params: Promise<{ patientId: string }> }) => Promise<NextResponse>, patientId: string, req: Request): Promise<NextResponse> {
  return handler(req, { params: Promise.resolve({ patientId }) });
}

beforeEach(() => {
  for (const t of tables.values()) t.reset();
  state.patient = {
    id: PID,
    clinic_id: CID,
    metadata: { source: 'موقع الويب', status: 'جديد', treatment_closure: { status: 'completed' } },
  };
  state.balance = { outstanding_amount: 0 };
  state.imagingRequests = [];
  state.imagingResults = [];
  state.appointmentsCount = 0;
  state.updateMatched = true;
  state.authorized = true;
});

describe('reverify before POST (race guard)', () => {
  it('blocks close when file already closed (route guard)', async () => {
    state.patient = {
      id: PID,
      clinic_id: CID,
      metadata: { source: 'موقع الويب', status: 'جديد', file_closure: { status: 'closed' }, treatment_closure: { status: 'completed' } },
    };
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', { action: 'close_file' }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('PATIENT_FILE_ALREADY_CLOSED');
  });

  it('blocks reopen when file already open (route guard)', async () => {
    state.patient = {
      id: PID,
      clinic_id: CID,
      metadata: { source: 'موقع الويب', status: 'جديد' },
    };
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', { action: 'reopen_file' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('PATIENT_FILE_NOT_CLOSED');
  });

  it('allows close when file is open and all guards pass', async () => {
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', { action: 'close_file' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.file_status).toBe('closed');
  });

  it('allows reopen when file is closed', async () => {
    state.patient = {
      id: PID,
      clinic_id: CID,
      metadata: { source: 'موقع الويب', status: 'جديد', file_closure: { status: 'closed' } },
    };
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', { action: 'reopen_file' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.file_status).toBe('open');
  });
});

describe('close/reopen with imaging and treatment conditions', () => {
  it('rejects close when pending imaging exists', async () => {
    state.imagingRequests = [{ id: 'ir-1', status: 'requested', imaging_status: null }];
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', { action: 'close_file' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'IMAGING_NOT_COMPLETE' });
  });

  it('allows close when imaging is finalized', async () => {
    state.imagingRequests = [{ id: 'ir-1', status: 'completed', imaging_status: 'delivered' }];
    state.imagingResults = [{ imaging_request_id: 'ir-1', status: 'finalized' }];
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', { action: 'close_file' }));
    expect(res.status).toBe(200);
  });

  it('rejects close when upcoming appointments exist', async () => {
    state.appointmentsCount = 1;
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', { action: 'close_file' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'PATIENT_FILE_CLOSE_BLOCKED_UPCOMING_APPOINTMENTS' });
  });

  it('rejects close for dental clinic without completed treatment', async () => {
    state.patient = {
      id: PID,
      clinic_id: CID,
      metadata: { source: 'موقع الويب', status: 'قيد المتابعة', file_closure: { status: 'open' }, treatment_closure: { status: 'in_progress' } },
    };
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', { action: 'close_file' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'TREATMENT_NOT_COMPLETE' });
  });

  it('allows close for dental clinic with completed treatment', async () => {
    state.patient = {
      id: PID,
      clinic_id: CID,
      metadata: { source: 'موقع الويب', status: 'مكتمل', file_closure: { status: 'open' }, treatment_closure: { status: 'completed' } },
    };
    const res = await callHandler(POST, PID, request(PID, CID, 'test-token', 'POST', { action: 'close_file' }));
    expect(res.status).toBe(200);
  });

  it('GET returns file_status from metadata.file_closure', async () => {
    state.patient = {
      id: PID,
      clinic_id: CID,
      metadata: { source: 'موقع الويب', status: 'جديد', file_closure: { status: 'closed', closed_at: '2026-01-01T00:00:00Z' } },
    };
    const res = await callHandler(GET, PID, request(PID, CID));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.file_status).toBe('closed');
  });
});

describe('PatientSearchResult fileStatus badge', () => {
  it('uses fileStatus from metadata.file_closure when provided', () => {
    const src = require('fs').readFileSync(
      require('path').join(process.cwd(), 'components/dashboard/patients/PatientSearchResult.tsx'),
      'utf8'
    );
    expect(src).toContain('fileStatus?:');
    expect(src).toContain('FILE_CLOSED_TONE');
    expect(src).toContain('FILE_OPEN_TONE');
    // Does NOT fall back to patient.status when fileStatus is unknown
    expect(src).not.toContain('fileStatus ?? patient.status');
  });

  it('patient list page passes fileStatus computed from metadata.file_closure', () => {
    const src = require('fs').readFileSync(
      require('path').join(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/page.tsx'),
      'utf8'
    );
    expect(src).toContain('file_closure');
    expect(src).toContain('fileStatus={fileStatus}');
  });

  it('detail page reverifies file status before POST', () => {
    const src = require('fs').readFileSync(
      require('path').join(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx'),
      'utf8'
    );
    expect(src).toContain('reverifyFileStatus');
    expect(src).toContain('serverFileStatus');
    expect(src).toContain('expectedStatus');
    // null → block POST, no unknown-state fallback
    expect(src).toContain("serverFileStatus === null");
    expect(src).toContain('تعذر التحقق من حالة الملف');
  });
});

describe('unknown / missing file_closure handling', () => {
  it('detail page blocks POST when reverify returns null (unknown status)', () => {
    const src = require('fs').readFileSync(
      require('path').join(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx'),
      'utf8'
    );
    // If serverFileStatus is null, POST is aborted before reaching fetch.
    expect(src).toContain("if (serverFileStatus === null)");
    expect(src).toContain('setTreatmentModal(null);');
    expect(src).toContain('return;');
  });

  it('patient list page does not assume open when file_closure is missing', () => {
    const src = require('fs').readFileSync(
      require('path').join(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/page.tsx'),
      'utf8'
    );
    // fileStatus = null when file_closure missing → unknown, not misleading 'open'
    expect(src).toContain("fileClosure ? 'open' : null");
    // No second/default 'open' fallback
    expect(src).not.toMatch(/fileStatus\s*=\s*fileClosure\?\.status\s*===\s*'closed'\s*\?\s*'closed'\s*:\s*'open'/);
  });

  it('patient list renders each result once (single map)', () => {
    const src = require('fs').readFileSync(
      require('path').join(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/page.tsx'),
      'utf8'
    );
    const mapCount = (src.match(/outcome\.results\.map/g) || []).length;
    expect(mapCount).toBe(1);
    expect(src).toContain('fileStatus={fileStatus}');
  });

  it('PatientSearchResult displays closed badge when file_closure.status = closed', () => {
    const src = require('fs').readFileSync(
      require('path').join(process.cwd(), 'components/dashboard/patients/PatientSearchResult.tsx'),
      'utf8'
    );
    expect(src).toContain('fileStatus?:');
    expect(src).toContain('FILE_CLOSED_TONE');
    expect(src).toContain('الملف مغلق');
    expect(src).toContain('FILE_OPEN_TONE');
    expect(src).toContain('الملف مفتوح');
    // Does NOT fall back to patient.status when fileStatus is unknown
    expect(src).not.toContain('fileStatus ?? patient.status');
  });

  it('patient list does not fall back to treatment status when file_closure is missing', () => {
    const src = require('fs').readFileSync(
      require('path').join(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/page.tsx'),
      'utf8'
    );
    // fileStatus = null when file_closure missing → unknown, not 'open'
    expect(src).toContain("fileClosure ? 'open' : null");
  });
});
