import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  authorized: true,
  prospects: [] as Array<{
    id: string;
    clinic_name: string;
    city: string;
    status: string;
    phone: string | null;
    email: string | null;
    website: string | null;
    metadata: Record<string, unknown>;
  }>,
}));

const mocks = vi.hoisted(() => ({
  enrichProspect: vi.fn(),
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: vi.fn(async () => state.authorized
    ? { ok: true, admin: { id: 'admin', user_id: 'admin-user', email: 'admin@example.test', role: 'owner' } }
    : { ok: false, status: 403 }),
}));

vi.mock('@/lib/services/prospecting/enrichProspect', () => ({
  enrichProspect: mocks.enrichProspect,
  ProspectEnrichmentError: class ProspectEnrichmentError extends Error {},
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table !== 'prospects') throw new Error(`Unexpected table: ${table}`);
      const filters: Record<string, unknown> = {};
      let updateValues: Record<string, unknown> | null = null;
      let limit = Number.POSITIVE_INFINITY;
      let cursor: string | null = null;
      const query: any = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return query;
        },
        gt: (_column: string, value: string) => {
          cursor = value;
          return query;
        },
        order: () => query,
        limit: (value: number) => {
          limit = value;
          return query;
        },
        update: (values: Record<string, unknown>) => {
          updateValues = values;
          return query;
        },
        maybeSingle: async () => {
          const row = state.prospects.find((prospect) =>
            Object.entries(filters).every(([key, value]) => prospect[key as keyof typeof prospect] === value),
          );
          if (!row) return { data: null, error: null };
          if (updateValues) {
            Object.assign(row, updateValues);
            return { data: { id: row.id }, error: null };
          }
          return { data: row, error: null };
        },
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
          const matchingRows = state.prospects
            .filter((prospect) => Object.entries(filters).every(([key, value]) => prospect[key as keyof typeof prospect] === value))
            .filter((prospect) => !cursor || prospect.id > cursor);
          if (updateValues) {
            matchingRows.forEach((prospect) => Object.assign(prospect, updateValues));
          }
          const rows = matchingRows
            .sort((left, right) => left.id.localeCompare(right.id))
            .slice(0, limit)
            .map(({ id }) => ({ id }));
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  },
}));

import { POST } from '@/app/api/admin/prospects/enrich/route';

const firstId = 'a4e328d6-0d21-4756-b369-8dc86bb85ef7';
const secondId = 'b4e328d6-0d21-4756-b369-8dc86bb85ef7';

function request(body: unknown) {
  return new Request('https://app.test/api/admin/prospects/enrich', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function prospect(id: string, clinicName: string) {
  return {
    id,
    clinic_name: clinicName,
    city: 'Nablus',
    status: 'needs_enrichment',
    phone: null,
    email: null,
    website: null,
    metadata: { source: 'osm' },
  };
}

describe('admin prospect enrichment API', () => {
  beforeEach(() => {
    state.authorized = true;
    state.prospects = [prospect(firstId, 'Smile Dental'), prospect(secondId, 'Unknown Dental')];
    mocks.enrichProspect.mockReset().mockResolvedValue({
      phone: '+970 59 123 4567',
      email: 'info@smile.example.test',
      website: 'https://smile.example.test',
      sourceUrl: 'https://smile.example.test/contact',
      confidence: 0.9,
    });
  });

  it('enriches one needs_enrichment prospect and saves contacts, status, and metadata', async () => {
    const response = await POST(request({ prospectId: firstId }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ enriched: 1, failed: 0 });
    expect(state.prospects[0]).toMatchObject({
      status: 'new',
      phone: '+970 59 123 4567',
      email: 'info@smile.example.test',
      website: 'https://smile.example.test',
      metadata: {
        source: 'osm',
        enrichment_source: 'https://smile.example.test/contact',
        enrichment_confidence: 0.9,
      },
    });
    expect(Number.isNaN(Date.parse(String(state.prospects[0].metadata.enriched_at)))).toBe(false);
  });

  it('processes a batch and stores failure timestamps without changing failed status', async () => {
    mocks.enrichProspect
      .mockResolvedValueOnce({
        phone: '+970 59 123 4567',
        email: null,
        website: null,
        sourceUrl: 'https://smile.example.test/contact',
        confidence: 0.8,
      })
      .mockResolvedValueOnce(null);

    const response = await POST(request({ prospectIds: [firstId, secondId], batch: true }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ enriched: 1, failed: 1 });
    expect(state.prospects[0].status).toBe('new');
    expect(state.prospects[1].status).toBe('needs_enrichment');
    expect(state.prospects[1].metadata).toMatchObject({
      source: 'osm',
      enrichment_failed_reason: 'لم نعثر على بيانات تواصل إضافية موثوقة.',
    });
    expect(Number.isNaN(Date.parse(String(state.prospects[1].metadata.enrichment_attempted_at)))).toBe(false);
  });

  it('saves a valid phone from another country without review metadata', async () => {
    state.prospects[0].metadata.phone_validation = {
      status: 'needs_review',
      detected_country: 'IL',
    };
    mocks.enrichProspect.mockResolvedValueOnce({
      phone: '+20 10 0691 3000',
      email: 'info@smile.example.test',
      website: 'https://smile.example.test',
      sourceUrl: 'https://smile.example.test/contact',
      confidence: 0.9,
    });

    const response = await POST(request({ prospectId: firstId }));

    expect(response.status).toBe(200);
    expect(state.prospects[0]).toMatchObject({
      status: 'new',
      phone: '+20 10 0691 3000',
    });
    expect(state.prospects[0].metadata).not.toHaveProperty('phone_validation');
  });

  it('selects a batch of needs_enrichment prospects when requested', async () => {
    const response = await POST(request({ batch: true }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ enriched: 2, failed: 0 });
    expect(mocks.enrichProspect).toHaveBeenCalledTimes(2);
    expect(state.prospects.every((row) => row.status === 'new')).toBe(true);
  });

  it('limits each batch page to five and returns a cursor for the next page', async () => {
    const ids = [
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',
      '00000000-0000-4000-8000-000000000004',
      '00000000-0000-4000-8000-000000000005',
      '00000000-0000-4000-8000-000000000006',
    ];
    state.prospects = ids.map((id, index) => prospect(id, `Dental Clinic ${index + 1}`));

    const response = await POST(request({ batch: true }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.details).toHaveLength(5);
    expect(body.nextCursor).toBe(ids[4]);
    expect(state.prospects[5].status).toBe('needs_enrichment');
  });

  it('returns 400 when an individual prospect does not need enrichment', async () => {
    state.prospects[0].status = 'new';
    const response = await POST(request({ prospectId: firstId }));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body).toMatchObject({
      enriched: 0,
      failed: 1,
      error: 'هذه العيادة ليست بحالة بحاجة إلى إثراء.',
    });
    expect(mocks.enrichProspect).not.toHaveBeenCalled();
  });

  it('returns 404 for an individual prospect that does not exist', async () => {
    const missingId = 'c4e328d6-0d21-4756-b369-8dc86bb85ef7';
    const response = await POST(request({ prospectId: missingId }));
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body).toMatchObject({
      enriched: 0,
      failed: 1,
      error: 'العيادة المحتملة غير موجودة.',
    });
    expect(mocks.enrichProspect).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated requests', async () => {
    state.authorized = false;
    const response = await POST(request({ prospectId: firstId }));

    expect(response.status).toBe(403);
    expect(mocks.enrichProspect).not.toHaveBeenCalled();
  });
});
