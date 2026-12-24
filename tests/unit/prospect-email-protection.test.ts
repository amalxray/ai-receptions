import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  insertResult: { data: { id: 'email-record-id' }, error: null as null | { code?: string; message: string } },
  duplicateResult: { data: null as null | { id: string }, error: null as null | { message: string } },
  priorEmail: null as null | {
    prospect_id: string;
    type: string;
    status: string;
    created_at: string;
  },
  pendingEmail: null as null | { prospect_id: string; type: string },
  staleQueueUpdate: {
    values: null as null | { status: string; error: string },
    filters: [] as Array<[string, string]>,
  },
  prospect: null as null | {
    id: string;
    clinic_name: string;
    doctor_name: string | null;
    notes: string | null;
    email: string;
    city: string;
    status: string;
    metadata: Record<string, unknown>;
    unsubscribe_token: string;
    unsubscribed_at: string | null;
  },
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      let prospectLookup = false;
      if (table === 'prospect_emails') {
        type CleanupQuery = {
          eq: (column: string, value: string) => CleanupQuery;
          lt: (column: string, value: string) => CleanupQuery;
          select: (columns: string) => CleanupQuery;
          maybeSingle: () => Promise<{ data: { id: string } | null; error: null }>;
        };
        const cleanupQuery: CleanupQuery = {
          eq: vi.fn((column: string, value: string) => {
            state.staleQueueUpdate.filters.push([column, value]);
            return cleanupQuery;
          }),
          lt: vi.fn((column: string, value: string) => {
            state.staleQueueUpdate.filters.push([column, value]);
            return cleanupQuery;
          }),
          select: vi.fn(() => cleanupQuery),
          maybeSingle: vi.fn(async () => {
            const filters = Object.fromEntries(state.staleQueueUpdate.filters);
            const prior = state.priorEmail;
            if (
              prior
              && prior.prospect_id === filters.prospect_id
              && prior.type === filters.type
              && prior.status === filters.status
              && prior.created_at < String(filters.created_at)
            ) {
              prior.status = 'failed';
              return { data: { id: 'stale-email-id' }, error: null };
            }
            return { data: null, error: null };
          }),
        };
        type EmailInsertQuery = {
          insert: (values: { prospect_id: string; type: string }) => EmailInsertQuery;
          update: (values: { status: string; error: string }) => CleanupQuery;
          select: (columns: string) => EmailInsertQuery;
          single: () => Promise<typeof state.insertResult>;
        };
        const query: EmailInsertQuery = {
          insert: vi.fn((values: { prospect_id: string; type: string }) => {
            state.pendingEmail = values;
            return query;
          }),
          update: vi.fn((values: { status: string; error: string }) => {
            state.staleQueueUpdate.values = values;
            state.staleQueueUpdate.filters = [];
            return cleanupQuery;
          }),
          select: vi.fn(() => query),
          single: vi.fn(async () => {
            const prior = state.priorEmail;
            if (
              prior
              && state.pendingEmail
              && prior.prospect_id === state.pendingEmail.prospect_id
              && prior.type === state.pendingEmail.type
              && prior.status !== 'failed'
            ) {
              return { data: null, error: { code: '23505', message: 'duplicate' } };
            }
            return state.insertResult;
          }),
        };
        return query;
      }

      const query = {
        select: vi.fn(() => query),
        ilike: vi.fn(() => query),
        not: vi.fn(() => query),
        limit: vi.fn(() => query),
        eq: vi.fn(() => {
          prospectLookup = true;
          return query;
        }),
        maybeSingle: vi.fn(async () => (
          prospectLookup
            ? { data: state.prospect, error: null }
            : state.duplicateResult
        )),
      };
      return query;
    },
  },
}));

import {
  canSendEmail,
  claimEmailSlot,
  sendProspectEmail,
} from '@/lib/services/prospecting/prospectEmail';
import { PLATFORM_LINKS, PLATFORM_LINKS_ARABIC_BLOCK } from '@/lib/communications/platformLinks';

describe('prospect email protection helpers', () => {
  beforeEach(() => {
    state.insertResult = { data: { id: 'email-record-id' }, error: null };
    state.duplicateResult = { data: null, error: null };
    state.priorEmail = null;
    state.pendingEmail = null;
    state.staleQueueUpdate = { values: null, filters: [] };
    state.prospect = {
      id: 'prospect-id',
      clinic_name: 'عيادة النور',
      doctor_name: 'د. نور',
      notes: 'مهتمة بتحسين متابعة المرضى',
      email: 'clinic@example.test',
      city: 'نابلس',
      status: 'new',
      metadata: {},
      unsubscribe_token: 'unsubscribe-token',
      unsubscribed_at: null,
    };
  });

  it('claims an available email slot', async () => {
    await expect(claimEmailSlot('prospect-id', 'initial', {
      subject: 'Subject',
      body: 'Body',
    })).resolves.toBe('email-record-id');
  });

  it('returns null when the email slot already exists', async () => {
    state.priorEmail = {
      prospect_id: 'prospect-id',
      type: 'initial',
      status: 'sent',
      created_at: new Date().toISOString(),
    };
    await expect(claimEmailSlot('prospect-id', 'initial')).resolves.toBeNull();
  });

  it('allows retry after a previous failed email reservation', async () => {
    state.priorEmail = {
      prospect_id: 'prospect-id',
      type: 'initial',
      status: 'failed',
      created_at: new Date().toISOString(),
    };

    await expect(claimEmailSlot('prospect-id', 'initial')).resolves.toBe('email-record-id');
  });

  it('reclaims a queued email reservation only after it is older than one hour', async () => {
    state.priorEmail = {
      prospect_id: 'prospect-id',
      type: 'initial',
      status: 'queued',
      created_at: new Date(Date.now() - 61 * 60 * 1000).toISOString(),
    };

    await expect(claimEmailSlot('prospect-id', 'initial')).resolves.toBe('email-record-id');

    expect(state.priorEmail.status).toBe('failed');
    expect(state.staleQueueUpdate.values).toMatchObject({ status: 'failed' });
    expect(state.staleQueueUpdate.filters).toEqual(expect.arrayContaining([
      ['prospect_id', 'prospect-id'],
      ['type', 'initial'],
      ['status', 'queued'],
    ]));
    const cutoff = state.staleQueueUpdate.filters.find(([column]) => column === 'created_at')?.[1];
    expect(cutoff).toBeDefined();
    expect(Date.parse(cutoff!)).toBeGreaterThan(Date.now() - 61 * 60 * 1000);
    expect(Date.parse(cutoff!)).toBeLessThanOrEqual(Date.now() - 60 * 60 * 1000);
  });

  it('keeps a recently queued email reservation from being sent twice', async () => {
    state.priorEmail = {
      prospect_id: 'prospect-id',
      type: 'initial',
      status: 'queued',
      created_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    };

    await expect(claimEmailSlot('prospect-id', 'initial')).resolves.toBeNull();
    expect(state.priorEmail.status).toBe('queued');
  });

  it('surfaces database failures while claiming a slot', async () => {
    state.insertResult = { data: null, error: { code: 'XX000', message: 'database unavailable' } };
    await expect(claimEmailSlot('prospect-id', 'initial')).rejects.toThrow('database unavailable');
  });

  it('blocks a prospect that unsubscribed directly', async () => {
    await expect(canSendEmail({
      email: 'clinic@example.test',
      unsubscribed_at: '2026-01-01T00:00:00.000Z',
    })).resolves.toBe(false);
  });

  it('blocks a prospect when another record with the same email unsubscribed', async () => {
    state.duplicateResult = { data: { id: 'other-prospect' }, error: null };
    await expect(canSendEmail({
      email: 'Clinic@Example.test',
      unsubscribed_at: null,
    })).resolves.toBe(false);
  });

  it('allows an active email with no unsubscribed duplicate', async () => {
    await expect(canSendEmail({
      email: 'clinic@example.test',
      unsubscribed_at: null,
    })).resolves.toBe(true);
  });

  it('includes the central links block once in the default prospect email preview', async () => {
    const result = await sendProspectEmail(
      'prospect-id',
      { preview: true },
      { useDefaultBody: true },
    );

    expect(result).toHaveProperty('preview', true);
    if (!('body' in result)) throw new Error('Expected a prospect email preview body');
    expect(result.body).toContain('السادة/ فريق عيادة النور المحترمين');
    expect(result.body).toContain('1️⃣ وكلاء رقميون 24/7');
    expect(result.body).toContain('47 مدينة');
    expect(result.body).toContain('info@dentairec.com');
    expect(result.body).toContain(PLATFORM_LINKS_ARABIC_BLOCK);
    expect(result.body.split(PLATFORM_LINKS.showcaseImaging)).toHaveLength(2);
  });

  it('rejects batch email when the prospect is in a status outside the allowed set', async () => {
    state.prospect = { ...state.prospect!, status: 'archived' };

    await expect(sendProspectEmail(
      'prospect-id',
      { generateDraft: true },
      { type: 'initial', allowedStatuses: ['new', 'contacted'] },
    )).rejects.toMatchObject({ status: 409 });
  });

  it('blocks email previews and sends for prospects that need enrichment', async () => {
    state.prospect = { ...state.prospect!, status: 'needs_enrichment' };

    await expect(sendProspectEmail(
      'prospect-id',
      { generateDraft: true, preview: true },
      { type: 'initial' },
    )).rejects.toMatchObject({
      status: 409,
      code: 'NEEDS_ENRICHMENT',
      message: 'هذه العيادة بحاجة إلى إثراء بياناتها قبل التواصل. أضف وسيلة تواصل أولاً.',
    });
  });

  it('allows initial email preview for a contacted prospect when the UI was stale', async () => {
    state.prospect = { ...state.prospect!, status: 'contacted' };

    await expect(sendProspectEmail(
      'prospect-id',
      { generateDraft: true, preview: true },
      { type: 'initial', allowedStatuses: ['new', 'contacted'] },
    )).resolves.toMatchObject({ preview: true });
  });

  it('uses the doctor name and stored note in a generated prospect email preview', async () => {
    const result = await sendProspectEmail(
      'prospect-id',
      { generateDraft: true, preview: true },
      { type: 'initial', allowedStatuses: ['new', 'contacted'] },
    );

    if (!('body' in result)) throw new Error('Expected a prospect email preview body');
    expect(result.body).toContain('إلى د. نور وفريق عيادة النور المحترمين،');
    expect(result.body).toContain('يسرّنا التعرف إلى احتياجات عيادتكم وتقديم عرض يناسبها.');
    expect(result.body).not.toContain('مهتمة بتحسين متابعة المرضى');
    expect(result.body).toContain('/unsubscribe/unsubscribe-token');
  });
});
