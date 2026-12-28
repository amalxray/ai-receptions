import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  error: null as { message: string } | null,
  filters: [] as Array<[string, ...unknown[]]>,
  permissionDenied: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn(() => {
      const query: Record<string, unknown> = {};
      query.select = (...args: unknown[]) => { mocks.filters.push(['select', ...args]); return query; };
      query.eq = (...args: unknown[]) => { mocks.filters.push(['eq', ...args]); return query; };
      query.is = (...args: unknown[]) => { mocks.filters.push(['is', ...args]); return query; };
      query.in = (...args: unknown[]) => { mocks.filters.push(['in', ...args]); return query; };
      query.order = (...args: unknown[]) => { mocks.filters.push(['order', ...args]); return query; };
      query.limit = (...args: unknown[]) => { mocks.filters.push(['limit', ...args]); return query; };
      query.or = (...args: unknown[]) => { mocks.filters.push(['or', ...args]); return query; };
      query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({ data: mocks.rows, error: mocks.error }).then(resolve, reject);
      return query;
    }),
  },
}));
vi.mock('@/lib/services/permissionGate', () => ({ permissionDenied: mocks.permissionDenied }));
vi.mock('@/lib/server/logging', () => ({ logEvent: mocks.logEvent }));
vi.mock('@/lib/services/patientTreatmentPlans', () => ({
  authorizeClinicalPlanAction: vi.fn(),
  authorizeTreatmentEstimateAction: vi.fn(),
}));

import { GET as listMedicalFiles } from '@/app/api/clinic/medical-files/list/route';
import { requireConsentFilesInPatientScope } from '@/lib/services/patientTreatmentPlanAccess';

describe('medical files reused by treatment-plan consent', () => {
  beforeEach(() => {
    mocks.rows = [];
    mocks.error = null;
    mocks.filters = [];
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.logEvent.mockReset();
  });

  it('returns the actual medical_files fields and paged response without requiring a file status', async () => {
    const row = {
      id: 'file-1', clinic_id: 'clinic-1', patient_id: 'patient-1',
      original_filename: 'signed-plan.pdf', file_type: 'pdf', medical_category: 'other',
      created_at: '2026-12-27T12:00:00.000Z', deleted_at: null,
    };
    mocks.rows = [row];
    const response = await listMedicalFiles(new Request('http://local.test/api/clinic/medical-files/list?clinic_id=clinic-1&patient_id=patient-1&limit=10'));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.data[0]).toEqual(row);
    expect(body.data[0]).not.toHaveProperty('status');
    expect(body.has_more).toBe(false);
    expect(mocks.filters).toContainEqual(['eq', 'clinic_id', 'clinic-1']);
    expect(mocks.filters).toContainEqual(['eq', 'patient_id', 'patient-1']);
    expect(mocks.filters).not.toContainEqual(['eq', 'status', 'confirmed']);
  });

  it('validates a consent file by id, clinic, patient, and non-deleted row only', async () => {
    mocks.rows = [{ id: 'file-1' }];
    await expect(requireConsentFilesInPatientScope('clinic-1', 'patient-1', ['file-1'])).resolves.toBeNull();
    expect(mocks.filters).toContainEqual(['eq', 'clinic_id', 'clinic-1']);
    expect(mocks.filters).toContainEqual(['eq', 'patient_id', 'patient-1']);
    expect(mocks.filters).toContainEqual(['is', 'deleted_at', null]);
    expect(mocks.filters).toContainEqual(['in', 'id', ['file-1']]);
    expect(mocks.filters).not.toContainEqual(['eq', 'status', 'confirmed']);
  });
});
