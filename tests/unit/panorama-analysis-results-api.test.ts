import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorization: {
    authorized: true,
    user: { id: 'user-1' },
    role: 'doctor',
  } as Record<string, unknown>,
  rows: {} as Record<string, unknown>,
  errors: {} as Record<string, { message: string }>,
  filters: [] as Array<{ table: string; column: string; value: unknown }>,
  fromTables: [] as string[],
  authorizeClinicRequest: vi.fn(),
  roleDenied: vi.fn(() => null),
}));

vi.mock('@/lib/services/clinicAuthorization', () => ({
  authorizeClinicRequest: mocks.authorizeClinicRequest,
  DATA_ROLES: ['owner', 'manager', 'doctor', 'receptionist', 'staff'],
  roleDenied: mocks.roleDenied,
}));

vi.mock('@/lib/config', () => ({
  getSupabaseEnvConfig: () => ({ isConfigured: true }),
}));

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: () => ({ ok: true }),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      mocks.fromTables.push(table);
      type Query = {
        select: (columns: string) => Query;
        eq: (column: string, value: unknown) => Query;
        is: (column: string, value: unknown) => Query;
        order: (column: string, options: { ascending: boolean }) => Query;
        limit: (count: number) => Query;
        maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }>;
      };
      let query: Query;
      query = {
        select: () => query,
        eq: (column, value) => {
          mocks.filters.push({ table, column, value });
          return query;
        },
        is: (column, value) => {
          mocks.filters.push({ table, column, value });
          return query;
        },
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({
          data: mocks.rows[table] ?? null,
          error: mocks.errors[table] ?? null,
        }),
      };
      return query;
    },
  },
}));

import { GET } from '@/app/api/ai/panorama-analyze/results/route';

const clinicId = 'clinic-1';
const patientId = 'patient-1';
const medicalFileId = 'file-1';

function request() {
  const params = new URLSearchParams({
    clinic_id: clinicId,
    patient_id: patientId,
    medical_file_id: medicalFileId,
  });
  return new Request(`https://example.test/api/ai/panorama-analyze/results?${params}`);
}

describe('GET panorama analysis results', () => {
  beforeEach(() => {
    mocks.authorization = { authorized: true, user: { id: 'user-1' }, role: 'doctor' };
    mocks.rows = {
      patients: { id: patientId },
      medical_files: { id: medicalFileId, medical_category: 'panorama' },
      medical_image_analyses: { id: 'analysis-1', predictions: [] },
      ai_training_annotations: { id: 'annotations-1', annotations: [] },
    };
    mocks.errors = {};
    mocks.filters = [];
    mocks.fromTables = [];
    mocks.authorizeClinicRequest.mockResolvedValue(mocks.authorization);
    mocks.roleDenied.mockReturnValue(null);
  });

  it('returns the latest analysis and annotations scoped to the authorized file', async () => {
    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        analysis: mocks.rows.medical_image_analyses,
        annotations: mocks.rows.ai_training_annotations,
      },
    });
    expect(mocks.authorizeClinicRequest).toHaveBeenCalledWith(expect.any(Request), clinicId);
    expect(mocks.filters).toEqual(
      expect.arrayContaining([
        { table: 'medical_files', column: 'clinic_id', value: clinicId },
        { table: 'medical_files', column: 'patient_id', value: patientId },
        { table: 'medical_image_analyses', column: 'clinic_id', value: clinicId },
        { table: 'medical_image_analyses', column: 'patient_id', value: patientId },
        { table: 'medical_image_analyses', column: 'medical_file_id', value: medicalFileId },
        { table: 'ai_training_annotations', column: 'clinic_id', value: clinicId },
        { table: 'ai_training_annotations', column: 'patient_id', value: patientId },
        { table: 'ai_training_annotations', column: 'medical_file_id', value: medicalFileId },
      ]),
    );
  });

  it('does not query results for an unauthorized request', async () => {
    mocks.authorization = { authorized: false, status: 401 };
    mocks.authorizeClinicRequest.mockResolvedValue(mocks.authorization);

    const response = await GET(request());

    expect(response.status).toBe(401);
    expect(mocks.fromTables).toEqual([]);
  });

  it('returns null for genuinely missing rows but surfaces a missing source table', async () => {
    mocks.rows.medical_image_analyses = null;
    mocks.rows.ai_training_annotations = null;

    const emptyResponse = await GET(request());

    expect(emptyResponse.status).toBe(200);
    expect(await emptyResponse.json()).toEqual({
      data: { analysis: null, annotations: null },
    });

    mocks.errors.medical_image_analyses = { message: 'table missing' };
    const errorResponse = await GET(request());

    expect(errorResponse.status).toBe(500);
    expect(await errorResponse.json()).toEqual({ error: 'تعذر استرجاع نتائج تحليل الأشعة.' });
  });
});
