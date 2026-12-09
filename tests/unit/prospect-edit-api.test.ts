import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  authorized: true,
  prospect: {
    id: 'd6d3ea46-074a-4fdb-b502-fd2259ab6739',
    clinic_name: 'عيادة الاختبار',
    phone: '0598119587',
    country: 'PS',
    email: 'old@example.test',
    website: 'https://old.example.test',
  },
  update: null as Record<string, unknown> | null,
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: vi.fn(async () => state.authorized
    ? { ok: true, admin: { id: 'admin', user_id: 'admin-user', email: 'admin@example.test', role: 'owner' } }
    : { ok: false, status: 403 }),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table !== 'prospects') throw new Error(`Unexpected table: ${table}`);
      const query = {
        update: (value: Record<string, unknown>) => {
          state.update = value;
          return query;
        },
        eq: () => query,
        select: () => query,
        maybeSingle: async () => ({
          data: state.update ? { ...state.prospect, ...state.update } : null,
          error: null,
        }),
      };
      return query;
    },
  },
}));

import { PATCH } from '@/app/api/admin/prospects/[id]/route';
import { normalizePhoneToInternational } from '@/lib/utils/whatsapp';

const prospectId = state.prospect.id;
const context = { params: { id: prospectId } };

function patch(body: unknown) {
  return PATCH(new Request(`https://app.test/api/admin/prospects/${prospectId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }), context);
}

describe('admin prospect edit API', () => {
  beforeEach(() => {
    state.authorized = true;
    state.update = null;
    state.prospect = {
      id: prospectId,
      clinic_name: 'عيادة الاختبار',
      phone: '0598119587',
      country: 'PS',
      email: 'old@example.test',
      website: 'https://old.example.test',
    };
  });

  it('normalizes a local Palestinian number into international format for preview and saving', async () => {
    const phone = normalizePhoneToInternational('0598119587', 'PS');
    const response = await patch({ phone });
    const { data } = await response.json();

    expect(phone).toBe('+970598119587');
    expect(response.status).toBe(200);
    expect(state.update).toEqual({ phone: '+970598119587' });
    expect(data.phone).toBe('+970598119587');
  });

  it('keeps an already international phone number unchanged', () => {
    expect(normalizePhoneToInternational('+970598119587', 'PS')).toBe('+970598119587');
  });

  it('updates the country and uses it to normalize local numbers', async () => {
    const phone = normalizePhoneToInternational('0501234567', 'SA');
    const response = await patch({ country: 'SA', phone });
    const { data } = await response.json();

    expect(phone).toBe('+966501234567');
    expect(response.status).toBe(200);
    expect(state.update).toEqual({ country: 'SA', phone: '+966501234567' });
    expect(data.country).toBe('SA');
  });

  it('rejects fields outside the edit allowlist', async () => {
    const response = await patch({ phone: '+970598119587', status: 'converted' });

    expect(response.status).toBe(400);
    expect(state.update).toBeNull();
  });

  it('rejects edits from a non-admin', async () => {
    state.authorized = false;
    const response = await patch({ phone: '+970598119587' });

    expect(response.status).toBe(403);
    expect(state.update).toBeNull();
  });
});
